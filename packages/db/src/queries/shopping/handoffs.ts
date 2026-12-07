import { createHmac, randomBytes, randomInt } from "node:crypto"
import { isIP } from "node:net"
import type { DbClient } from "../types"
import { ShoppingError } from "./errors"
import { type PresentedShop, presentShop, resolveShopCode } from "./shop"

/**
 * Install handoff (deferred deep link). The web Download tap stores a 24-hour
 * handoff: shop + hashed coarse signals + an Android Play Install Referrer
 * token + an iOS clipboard code. On first launch the app claims it by the
 * referrer token or the pasted code (exact), or by fingerprint within an hour
 * (probabilistic, always confirmed by the shopper). Claiming deletes it.
 */

type Env = Readonly<Record<string, string | undefined>>

export const SHOP_HANDOFF_TTL_MS = 24 * 60 * 60_000
export const SHOP_HANDOFF_MATCH_WINDOW_MS = 60 * 60_000
export const SHOP_HANDOFF_MAX_CANDIDATES = 3
/** Play Store `referrer` parameter key the app looks for. */
export const SHOP_HANDOFF_REFERRER_KEY = "ewa_handoff"

const REFERRER_TOKEN = /^[A-Za-z0-9_-]{43}$/
// Crockford base32 without I, L, O, U: easy to read and to match when pasted.
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
const CLIPBOARD_CODE =
  /\bEWA-?([0-9A-HJKMNP-TV-Z]{4})-?([0-9A-HJKMNP-TV-Z]{4})\b/i

export type ShopHandoffSignals = {
  platform: "ios" | "android" | "other"
  /** OS major version as the browser or app sees it ("17", "14"). */
  osVersion?: string | null
  /** BCP 47 tag; only the primary language is compared. */
  language?: string | null
  /** IANA zone, e.g. "Africa/Lagos". */
  timeZone?: string | null
  /** CSS pixels / points; orientation is ignored. */
  screen?: { width: number; height: number } | null
}

function secret(env: Env) {
  const value =
    env.SHOPPING_CODE_SECRET ?? env.BETTER_AUTH_SECRET ?? env.AUTH_SECRET
  if (!value) throw new Error("Authentication secret is required")
  return value
}

function digest(kind: string, value: string, env: Env) {
  return createHmac("sha256", secret(env))
    .update(`shop-handoff:v1:${kind}:${value}`)
    .digest("hex")
}

/** IPv4 as-is; IPv6 reduced to its /64 (phones rotate the rest). */
export function normalizeHandoffNetwork(value: string | null | undefined) {
  const ip = value?.trim().toLowerCase()
  if (!ip) return null
  if (ip === "local") return ip
  const version = isIP(ip)
  if (version === 4) return ip
  if (version !== 6) return null
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1]
  if (mapped) return mapped
  const [head = "", tail = ""] = ip.split("::")
  const left = head ? head.split(":") : []
  const right = tail ? tail.split(":") : []
  const groups = ip.includes("::")
    ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right]
    : left
  return groups
    .slice(0, 4)
    .map((group) => Number.parseInt(group || "0", 16).toString(16))
    .join(":")
}

function primaryLanguage(value: string | null | undefined) {
  const tag = value?.trim().toLowerCase().split(/[-_]/)[0]
  return tag && /^[a-z]{2,3}$/.test(tag) ? tag : null
}

function timeZoneOf(value: string | null | undefined) {
  const zone = value?.trim()
  return zone && zone.length <= 64 && /^[A-Za-z0-9_+\-/]+$/.test(zone)
    ? zone
    : null
}

function screenOf(value: ShopHandoffSignals["screen"]) {
  if (!value) return null
  const width = Math.round(value.width)
  const height = Math.round(value.height)
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 200 ||
    height < 200 ||
    width > 5000 ||
    height > 5000
  )
    return null
  return `${Math.min(width, height)}x${Math.max(width, height)}`
}

function osMajor(value: string | null | undefined) {
  const major = value?.trim().match(/^(\d{1,3})/)?.[1]
  return major ? String(Number(major)) : null
}

/** The stored (and compared) form of a request's signals. */
export function hashShopHandoffSignals(
  input: { network: string | null | undefined; signals: ShopHandoffSignals },
  env: Env = process.env,
) {
  const network = normalizeHandoffNetwork(input.network)
  const platform = input.signals.platform
  const language = primaryLanguage(input.signals.language)
  const timeZone = timeZoneOf(input.signals.timeZone)
  const screen = screenOf(input.signals.screen)
  const os = osMajor(input.signals.osVersion)
  return {
    platform,
    networkHash: network ? digest("network", network, env) : null,
    deviceHash:
      platform !== "other" && language && timeZone && screen
        ? digest(
            "device",
            [platform, language, timeZone, screen].join("|"),
            env,
          )
        : null,
    osVersionHash: os ? digest("os", `${platform}:${os}`, env) : null,
  }
}

function newClipboardCode() {
  let code = ""
  for (let index = 0; index < 8; index++)
    code += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)]
  return `EWA-${code.slice(0, 4)}-${code.slice(4)}`
}

/** `EWA-7K3Q-9PXD` (any case, dashes optional) inside pasted text, or null. */
export function parseShopHandoffClipboardCode(text: string | null | undefined) {
  const match = text?.match(CLIPBOARD_CODE)
  return match ? `EWA-${match[1]}-${match[2]}`.toUpperCase() : null
}

/** The referrer token inside the Play Install Referrer string (`ewa_handoff=<token>&utm_…`). */
export function parseShopHandoffReferrer(referrer: string | null | undefined) {
  if (!referrer) return null
  let params: URLSearchParams
  try {
    params = new URLSearchParams(
      referrer.includes("=") ? referrer : decodeURIComponent(referrer),
    )
  } catch {
    return null
  }
  const token = params.get(SHOP_HANDOFF_REFERRER_KEY)
  return token && REFERRER_TOKEN.test(token) ? token : null
}

/** Play Store listing link carrying the handoff (the web Download button on Android). */
export function playStoreUrlWithReferrer(storeUrl: string, referrer: string) {
  const url = new URL(storeUrl)
  url.searchParams.set("referrer", referrer)
  return url.toString()
}

/** What the web copies on the Download tap: the shop link with the code, so a later paste still finds the shop. */
export function shopHandoffClipboardText(shopUrl: string, code: string) {
  const url = new URL(shopUrl)
  url.searchParams.set("h", code)
  return url.toString()
}

export type CreatedShopHandoff = {
  handoffId: string
  expiresAt: Date
  /** Value for the Play Store `referrer` parameter: `ewa_handoff=<token>`. */
  androidReferrer: string
  /** Short code to copy to the clipboard on iOS (`EWA-XXXX-XXXX`). */
  clipboardCode: string
  shop: PresentedShop
}

/**
 * Web Download tap → a 24-hour handoff for this shop. Expired rows are
 * purged here (no cron). The raw referrer token and code are returned once
 * and never stored.
 */
export async function createShopInstallHandoff(
  db: DbClient,
  input: {
    token: string
    network: string | null | undefined
    signals: ShopHandoffSignals
  },
  env: Env = process.env,
  now = new Date(),
): Promise<CreatedShopHandoff> {
  const shop = await resolveShopCode(db, input.token, env, now)
  await db.shopInstallHandoff.deleteMany({ where: { expiresAt: { lte: now } } })
  const hashed = hashShopHandoffSignals(input, env)
  const referrerToken = randomBytes(32).toString("base64url")
  const clipboardCode = newClipboardCode()
  const expiresAt = new Date(now.getTime() + SHOP_HANDOFF_TTL_MS)
  const row = await db.shopInstallHandoff.create({
    data: {
      tenantId: shop.business.id,
      codeId: shop.codeId,
      referrerTokenHash: digest("referrer", referrerToken, env),
      clipboardCodeHash: digest("clipboard", clipboardCode, env),
      networkHash: hashed.networkHash,
      deviceHash: hashed.deviceHash,
      osVersionHash: hashed.osVersionHash,
      platform: hashed.platform,
      createdAt: now,
      expiresAt,
    },
    select: { id: true },
  })
  const { codeId: _codeId, ...presented } = shop
  return {
    handoffId: row.id,
    expiresAt,
    androidReferrer: `${SHOP_HANDOFF_REFERRER_KEY}=${referrerToken}`,
    clipboardCode,
    shop: presented,
  }
}

const notFound = () =>
  new ShoppingError(
    "HANDOFF_NOT_FOUND",
    "We couldn't find the shop you came from. Scan the shop's code instead.",
  )

async function claimBy(
  db: DbClient,
  where: { referrerTokenHash: string } | { clipboardCodeHash: string },
  env: Env,
  now: Date,
) {
  const row = await db.shopInstallHandoff.findUnique({
    where,
    select: { id: true, tenantId: true, expiresAt: true },
  })
  if (!row) throw notFound()
  // Claiming (or finding it expired) deletes it; a second claim finds nothing.
  const deleted = await db.shopInstallHandoff.deleteMany({
    where: { id: row.id },
  })
  if (deleted.count !== 1 || row.expiresAt.getTime() <= now.getTime())
    throw notFound()
  return { shop: await presentShop(db, row.tenantId, env) }
}

/** Android first launch: the Play Install Referrer token (or the whole referrer string). */
export async function claimShopHandoffByReferrer(
  db: DbClient,
  input: { referrer: string },
  env: Env = process.env,
  now = new Date(),
) {
  const token = REFERRER_TOKEN.test(input.referrer.trim())
    ? input.referrer.trim()
    : parseShopHandoffReferrer(input.referrer)
  if (!token) throw notFound()
  return claimBy(
    db,
    { referrerTokenHash: digest("referrer", token, env) },
    env,
    now,
  )
}

/** iOS first launch: the pasted text (code, or the shop link carrying `?h=`). */
export async function claimShopHandoffByClipboard(
  db: DbClient,
  input: { text: string },
  env: Env = process.env,
  now = new Date(),
) {
  const code = parseShopHandoffClipboardCode(input.text)
  if (!code) throw notFound()
  return claimBy(
    db,
    { clipboardCodeHash: digest("clipboard", code, env) },
    env,
    now,
  )
}

async function findMatches(
  db: DbClient,
  input: { network: string | null | undefined; signals: ShopHandoffSignals },
  env: Env,
  now: Date,
) {
  const hashed = hashShopHandoffSignals(input, env)
  if (!hashed.networkHash || !hashed.deviceHash) return []
  const rows = await db.shopInstallHandoff.findMany({
    where: {
      networkHash: hashed.networkHash,
      deviceHash: hashed.deviceHash,
      createdAt: {
        gte: new Date(now.getTime() - SHOP_HANDOFF_MATCH_WINDOW_MS),
      },
      expiresAt: { gt: now },
    },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { id: true, tenantId: true, osVersionHash: true },
  })
  // A known, different OS version rules a row out; unknown on either side doesn't.
  return rows.filter(
    (row) =>
      !row.osVersionHash ||
      !hashed.osVersionHash ||
      row.osVersionHash === hashed.osVersionHash,
  )
}

/**
 * First launch without an exact claim: handoffs from the same network and
 * device signals in the last hour, one per shop, newest first, at most three.
 * Never claims: the app asks "Continue at <Shop>?" and confirms one.
 */
export async function matchShopInstallHandoffs(
  db: DbClient,
  input: { network: string | null | undefined; signals: ShopHandoffSignals },
  env: Env = process.env,
  now = new Date(),
) {
  const rows = await findMatches(db, input, env, now)
  const seen = new Set<string>()
  const candidates: { handoffId: string; shop: PresentedShop }[] = []
  for (const row of rows) {
    if (seen.has(row.tenantId)) continue
    seen.add(row.tenantId)
    try {
      candidates.push({
        handoffId: row.id,
        shop: await presentShop(db, row.tenantId, env),
      })
    } catch {
      // Shop switched off since the tap: not a candidate.
    }
    if (candidates.length === SHOP_HANDOFF_MAX_CANDIDATES) break
  }
  return { candidates }
}

/**
 * The shopper picked a matched shop. Rechecks that this request still matches
 * the handoff, then deletes every matching handoff for that shop (repeat taps).
 */
export async function confirmShopInstallHandoff(
  db: DbClient,
  input: {
    handoffId: string
    network: string | null | undefined
    signals: ShopHandoffSignals
  },
  env: Env = process.env,
  now = new Date(),
) {
  const rows = await findMatches(db, input, env, now)
  const picked = rows.find((row) => row.id === input.handoffId)
  if (!picked) throw notFound()
  const deleted = await db.shopInstallHandoff.deleteMany({
    where: {
      id: {
        in: rows
          .filter((row) => row.tenantId === picked.tenantId)
          .map((row) => row.id),
      },
    },
  })
  if (deleted.count < 1) throw notFound()
  return { shop: await presentShop(db, picked.tenantId, env) }
}
