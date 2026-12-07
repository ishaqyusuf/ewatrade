import { getStorefrontDomain } from "@ewatrade/utils"
import { activeBusinessLogoMarkPath } from "@ewatrade/utils/business-logo"
import type { PrismaClient } from "../../../generated/prisma/client"
import { runInOwnTransaction } from "../own-transaction"
import { readStorefrontStatus } from "../storefront-status"
import type { DbClient } from "../types"
import {
  type ShoppingCodeRow,
  createShoppingCodeRow,
  deriveShoppingCodeToken,
  resolveShoppingCode,
  revokeShoppingCodeInTransaction,
  shoppingCodeSelect,
} from "./codes"
import { ShoppingError } from "./errors"

/**
 * Public shop codes (plan 2026-12-07 shop codes): one active SHOP code per
 * business opens whichever customer experiences the business switched on.
 * Independent of the errand switch (`ShoppingBusinessSetting.enabled`).
 */

type Env = Readonly<Record<string, string | undefined>>

export type ShopExperiences = {
  /** Walk-in self-scan orders, paid at the till. */
  inStore: boolean
  /** Order online through the business's live storefront; null when off or not live. */
  online: { storefrontUrl: string } | null
}

export type PresentedShop = {
  /** The business's current shop-code token (public, printed on banners). */
  token: string
  business: {
    id: string
    name: string
    slug: string
    currencyCode: string
    /** API-relative; prefix with the API origin. Null shows initials. */
    logoPath: string | null
  }
  experiences: ShopExperiences
}

type StatusDb = Parameters<typeof readStorefrontStatus>[0]

/** The business's storefront address: an active custom domain, else `<slug>.<platform storefront domain>`. */
export function shopStorefrontUrl(
  input: { slug: string; customDomain: string | null },
  env: Env = process.env,
) {
  const host =
    input.customDomain ??
    `${input.slug}.${getStorefrontDomain(env.NEXT_PUBLIC_PLATFORM_DOMAIN ?? "ewatrade.com")}`
  return `https://${host}`
}

/** Whether the business's primary storefront is live, and its address. */
export async function readShopStorefront(
  db: StatusDb,
  input: { tenantId: string; slug: string },
  env: Env = process.env,
) {
  const status = await readStorefrontStatus(db, {
    tenantId: input.tenantId,
    storeIds: [],
    domainsEnabled: true,
  })
  return {
    live: status.state === "live",
    storefrontUrl: shopStorefrontUrl(
      { slug: input.slug, customDomain: status.customDomain },
      env,
    ),
  }
}

async function readSwitches(db: DbClient, tenantId: string) {
  const row = await db.shoppingBusinessSetting.findUnique({
    where: { tenantId },
    select: { enabled: true, inStore: true, online: true },
  })
  return {
    errand: row?.enabled === true,
    inStore: row?.inStore === true,
    online: row?.online === true,
  }
}

/** What a shop code opens right now. Online also needs a live storefront. */
export async function readShopExperiences(
  db: DbClient,
  input: { tenantId: string; slug: string },
  env: Env = process.env,
): Promise<ShopExperiences> {
  const switches = await readSwitches(db, input.tenantId)
  let online: ShopExperiences["online"] = null
  if (switches.online) {
    const storefront = await readShopStorefront(db as StatusDb, input, env)
    if (storefront.live) online = { storefrontUrl: storefront.storefrontUrl }
  }
  return { inStore: switches.inStore, online }
}

export function hasShopExperience(experiences: ShopExperiences) {
  return experiences.inStore || experiences.online !== null
}

/** Owner settings screen: every switch plus whether Online can be turned on. */
export async function getShoppingSettings(
  db: DbClient,
  input: { tenantId: string; slug: string },
  env: Env = process.env,
) {
  const [switches, storefront] = await Promise.all([
    readSwitches(db, input.tenantId),
    readShopStorefront(db as StatusDb, input, env),
  ])
  return {
    errand: switches.errand,
    inStore: switches.inStore,
    online: switches.online,
    storefrontLive: storefront.live,
    storefrontUrl: storefront.storefrontUrl,
  }
}

/**
 * Owner switches for the two customer experiences. Online can only be turned
 * on while the business's storefront is live (it reuses storefront checkout).
 */
export async function setShopExperiences(
  db: DbClient,
  input: {
    tenantId: string
    slug: string
    actorUserId: string
    inStore?: boolean
    online?: boolean
  },
  env: Env = process.env,
  now = new Date(),
) {
  if (input.inStore === undefined && input.online === undefined)
    throw new ShoppingError("INVALID_INPUT", "Choose a switch to change.")
  if (input.online === true) {
    const storefront = await readShopStorefront(db as StatusDb, input, env)
    if (!storefront.live)
      throw new ShoppingError(
        "STOREFRONT_NOT_LIVE",
        "Publish your online store first, then switch on online orders.",
      )
  }
  const changes = {
    ...(input.inStore === undefined ? {} : { inStore: input.inStore }),
    ...(input.online === undefined ? {} : { online: input.online }),
    experiencesChangedAt: now,
    changedByUserId: input.actorUserId,
  }
  await db.shoppingBusinessSetting.upsert({
    where: { tenantId: input.tenantId },
    create: { tenantId: input.tenantId, ...changes },
    update: changes,
  })
  return getShoppingSettings(db, input, env)
}

function presentShopCode(row: ShoppingCodeRow, env: Env) {
  const { tokenSalt: _salt, ...rest } = row
  return { ...rest, token: deriveShoppingCodeToken(row, env) }
}

/**
 * The business's public shop code, activated on first ask: an older INACTIVE
 * SHOP code (modelled before release) is switched on, otherwise one is created.
 */
export async function getOrActivateShopCode(
  db: PrismaClient,
  input: { tenantId: string; actorUserId: string },
  env: Env = process.env,
) {
  return runInOwnTransaction(db, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`shop-code:${input.tenantId}`}))`
    const active = await tx.shoppingCode.findFirst({
      where: { tenantId: input.tenantId, kind: "SHOP", status: "ACTIVE" },
      orderBy: { createdAt: "desc" },
      select: shoppingCodeSelect,
    })
    if (active) return presentShopCode(active, env)
    const inactive = await tx.shoppingCode.findFirst({
      where: { tenantId: input.tenantId, kind: "SHOP", status: "INACTIVE" },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    })
    if (inactive) {
      const row = await tx.shoppingCode.update({
        where: { id: inactive.id },
        data: { status: "ACTIVE" },
        select: shoppingCodeSelect,
      })
      return presentShopCode(row, env)
    }
    const { row } = await createShoppingCodeRow(
      tx,
      { ...input, kind: "SHOP", status: "ACTIVE" },
      env,
    )
    return presentShopCode(row, env)
  })
}

/**
 * Switches the printed shop code off and issues a new one (e.g. a copied
 * banner). Followers keep their shops; only the old QR stops working.
 */
export async function reissueShopCode(
  db: PrismaClient,
  input: { tenantId: string; actorUserId: string },
  env: Env = process.env,
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`shop-code:${input.tenantId}`}))`
    const current = await tx.shoppingCode.findMany({
      where: {
        tenantId: input.tenantId,
        kind: "SHOP",
        status: { in: ["ACTIVE", "INACTIVE"] },
      },
      select: { id: true },
    })
    for (const code of current)
      await revokeShoppingCodeInTransaction(tx, {
        tenantId: input.tenantId,
        codeId: code.id,
        actorUserId: input.actorUserId,
        now,
      })
    const { row } = await createShoppingCodeRow(
      tx,
      { ...input, kind: "SHOP", status: "ACTIVE" },
      env,
    )
    return presentShopCode(row, env)
  })
}

const businessSelect = {
  id: true,
  name: true,
  slug: true,
  currencyCode: true,
  isActive: true,
  activeLogo: { select: { id: true, state: true } },
} as const

function unavailable(name?: string) {
  return new ShoppingError(
    "SHOP_NOT_AVAILABLE",
    name
      ? `${name} isn't taking orders on ẸwáTrade yet.`
      : "This shop isn't taking orders on ẸwáTrade yet.",
  )
}

/**
 * A business as the shopper sees it: current shop-code token, name, logo and
 * the experiences that are on. Refuses with SHOP_NOT_AVAILABLE when the
 * business is inactive, has no active shop code, or has both switches off.
 */
export async function presentShop(
  db: DbClient,
  tenantId: string,
  env: Env = process.env,
): Promise<PresentedShop> {
  const [tenant, code] = await Promise.all([
    db.tenant.findUnique({ where: { id: tenantId }, select: businessSelect }),
    db.shoppingCode.findFirst({
      where: { tenantId, kind: "SHOP", status: "ACTIVE" },
      orderBy: { createdAt: "desc" },
      select: { id: true, tokenSalt: true, expiresAt: true },
    }),
  ])
  if (!tenant?.isActive) throw unavailable()
  if (!code || (code.expiresAt && code.expiresAt.getTime() <= Date.now()))
    throw unavailable(tenant.name)
  const experiences = await readShopExperiences(
    db,
    { tenantId, slug: tenant.slug },
    env,
  )
  if (!hasShopExperience(experiences)) throw unavailable(tenant.name)
  return {
    token: deriveShoppingCodeToken(code, env),
    business: {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      currencyCode: tenant.currencyCode,
      logoPath: activeBusinessLogoMarkPath(tenant.activeLogo),
    },
    experiences,
  }
}

/** Shopper calls for one business: refuses unless the shop is available (and in-store is on when asked). */
export async function requireShop(
  db: DbClient,
  input: { tenantId: string; inStore?: boolean },
  env: Env = process.env,
) {
  const shop = await presentShop(db, input.tenantId, env)
  if (input.inStore && !shop.experiences.inStore)
    throw new ShoppingError(
      "SHOP_NOT_AVAILABLE",
      `${shop.business.name} isn't taking in-store orders on ẸwáTrade yet.`,
    )
  return shop
}

/**
 * A scanned (or handed-off) shop-code token → the shop, or a refusal:
 * CODE_UNKNOWN / CODE_REVOKED / CODE_INACTIVE / CODE_EXPIRED, CODE_WRONG_KIND
 * for a private access code, SHOP_NOT_AVAILABLE with both experiences off.
 */
export async function resolveShopCode(
  db: DbClient,
  token: string,
  env: Env = process.env,
  now = new Date(),
) {
  const resolved = await resolveShoppingCode(db, token, now)
  if (resolved.code.kind !== "SHOP")
    throw new ShoppingError(
      "CODE_WRONG_KIND",
      "This is a private shopping access code, not a shop code.",
    )
  const shop = await presentShop(db, resolved.business.id, env)
  return { ...shop, codeId: resolved.code.id }
}
