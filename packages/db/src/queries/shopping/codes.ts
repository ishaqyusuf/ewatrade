import { createHash, createHmac, randomBytes } from "node:crypto"
import type {
  Prisma,
  PrismaClient,
  ShoppingCodeKind,
} from "../../../generated/prisma/client"
import { runInOwnTransaction } from "../own-transaction"
import type { DbClient } from "../types"
import { ShoppingError } from "./errors"

/** What a scanned code lets the holder do, by kind. */
export const SHOPPING_CODE_GRANTS = {
  SHOPPING_ACCESS: ["shopping.trips"],
  SHOP: ["shopping.customer"],
} as const satisfies Record<ShoppingCodeKind, readonly string[]>

const TOKEN = /^[A-Za-z0-9_-]{43}$/

export function isShoppingCodeToken(value: string) {
  return TOKEN.test(value)
}

function codeSecret(env: Readonly<Record<string, string | undefined>>) {
  const secret =
    env.SHOPPING_CODE_SECRET ?? env.BETTER_AUTH_SECRET ?? env.AUTH_SECRET
  if (!secret) throw new Error("Authentication secret is required")
  return secret
}

/**
 * The token is an HMAC of the code id and a per-code salt, so the owner can
 * show the same QR again without the token being stored. Only its SHA-256 is
 * kept for lookup.
 */
export function deriveShoppingCodeToken(
  code: { id: string; tokenSalt: string },
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  return createHmac("sha256", codeSecret(env))
    .update(`shopping-code:v1:${code.id}:${code.tokenSalt}`)
    .digest("base64url")
}

export function hashShoppingCodeToken(token: string) {
  return createHash("sha256").update(`shopping-code:${token}`).digest("hex")
}

/** `https://chat.ewatrade.com/s/<token>`: the same app-linked host as store links. */
export function buildShoppingCodeUrl(origin: string, token: string) {
  const url = new URL(origin)
  if (url.protocol !== "https:" && url.hostname !== "localhost")
    throw new Error("Shopping code links need an HTTPS origin.")
  return `${url.origin}/s/${encodeURIComponent(token)}`
}

export const shoppingCodeSelect = {
  id: true,
  tenantId: true,
  kind: true,
  status: true,
  tokenSalt: true,
  tokenHint: true,
  expiresAt: true,
  maxUses: true,
  useCount: true,
  createdAt: true,
  revokedAt: true,
} as const
export type ShoppingCodeRow = Prisma.ShoppingCodeGetPayload<{
  select: typeof shoppingCodeSelect
}>

export async function createShoppingCodeRow(
  db: DbClient,
  input: {
    tenantId: string
    kind: ShoppingCodeKind
    status: "ACTIVE" | "INACTIVE"
    actorUserId: string
    expiresAt?: Date | null
    maxUses?: number | null
  },
  env: Readonly<Record<string, string | undefined>>,
) {
  const id = `shc${randomBytes(12).toString("hex")}`
  const tokenSalt = randomBytes(16).toString("base64url")
  const token = deriveShoppingCodeToken({ id, tokenSalt }, env)
  if (
    input.maxUses !== undefined &&
    input.maxUses !== null &&
    (!Number.isSafeInteger(input.maxUses) || input.maxUses < 1)
  )
    throw new ShoppingError("INVALID_INPUT", "Uses must be at least 1.")
  const row = await db.shoppingCode.create({
    data: {
      id,
      tenantId: input.tenantId,
      kind: input.kind,
      status: input.status,
      tokenHash: hashShoppingCodeToken(token),
      tokenSalt,
      tokenHint: token.slice(-4),
      expiresAt: input.expiresAt ?? null,
      maxUses: input.maxUses ?? null,
      createdByUserId: input.actorUserId,
    },
    select: shoppingCodeSelect,
  })
  return { row, token }
}

function present(
  row: ShoppingCodeRow,
  env: Readonly<Record<string, string | undefined>>,
) {
  const { tokenSalt: _salt, ...rest } = row
  return {
    ...rest,
    token: deriveShoppingCodeToken(row, env),
    grants: SHOPPING_CODE_GRANTS[row.kind],
  }
}

/** The business's current access code, created on first ask. */
export async function getOrCreateShoppingAccessCode(
  db: PrismaClient,
  input: { tenantId: string; actorUserId: string },
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  return runInOwnTransaction(db, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`shopping-code:${input.tenantId}`}))`
    const current = await tx.shoppingCode.findFirst({
      where: {
        tenantId: input.tenantId,
        kind: "SHOPPING_ACCESS",
        status: "ACTIVE",
      },
      orderBy: { createdAt: "desc" },
      select: shoppingCodeSelect,
    })
    if (current) return present(current, env)
    const { row } = await createShoppingCodeRow(
      tx,
      { ...input, kind: "SHOPPING_ACCESS", status: "ACTIVE" },
      env,
    )
    return present(row, env)
  })
}

/**
 * Switch the current access code off and issue a new one. Guests who joined
 * with the old code and never secured access lose it; secured members keep
 * access until the owner removes them.
 */
export async function reissueShoppingAccessCode(
  db: PrismaClient,
  input: {
    tenantId: string
    actorUserId: string
    expiresAt?: Date | null
    maxUses?: number | null
  },
  env: Readonly<Record<string, string | undefined>> = process.env,
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`shopping-code:${input.tenantId}`}))`
    const active = await tx.shoppingCode.findMany({
      where: {
        tenantId: input.tenantId,
        kind: "SHOPPING_ACCESS",
        status: "ACTIVE",
      },
      select: { id: true },
    })
    for (const code of active)
      await revokeShoppingCodeInTransaction(tx, {
        tenantId: input.tenantId,
        codeId: code.id,
        actorUserId: input.actorUserId,
        now,
      })
    const { row } = await createShoppingCodeRow(
      tx,
      { ...input, kind: "SHOPPING_ACCESS", status: "ACTIVE" },
      env,
    )
    return present(row, env)
  })
}

export async function revokeShoppingCode(
  db: PrismaClient,
  input: { tenantId: string; codeId: string; actorUserId: string },
  now = new Date(),
) {
  return runInOwnTransaction(db, (tx) =>
    revokeShoppingCodeInTransaction(tx, { ...input, now }),
  )
}

export async function revokeShoppingCodeInTransaction(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; codeId: string; actorUserId: string; now: Date },
) {
  const code = await tx.shoppingCode.findFirst({
    where: { id: input.codeId, tenantId: input.tenantId },
    select: { id: true, status: true },
  })
  if (!code) throw new ShoppingError("NOT_FOUND", "Code not found.")
  if (code.status !== "REVOKED")
    await tx.shoppingCode.update({
      where: { id: code.id },
      data: {
        status: "REVOKED",
        revokedAt: input.now,
        revokedByUserId: input.actorUserId,
      },
    })
  const guests = await tx.shoppingCodeJoin.findMany({
    where: { codeId: code.id, guest: true, removedAt: null },
    select: { id: true },
  })
  for (const join of guests)
    await removeJoinInTransaction(tx, {
      tenantId: input.tenantId,
      joinId: join.id,
      actorUserId: input.actorUserId,
      now: input.now,
    })
  return { codeId: code.id, guestsRemoved: guests.length }
}

/**
 * Owner removes one person who joined with a code. A membership the code
 * created is removed; an existing staff membership only loses shopping.trips.
 * A guest's device sessions end.
 */
export async function removeShoppingCodeJoin(
  db: PrismaClient,
  input: { tenantId: string; joinId: string; actorUserId: string },
  now = new Date(),
) {
  return runInOwnTransaction(db, (tx) =>
    removeJoinInTransaction(tx, { ...input, now }),
  )
}

async function removeJoinInTransaction(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; joinId: string; actorUserId: string; now: Date },
) {
  const join = await tx.shoppingCodeJoin.findFirst({
    where: { id: input.joinId, tenantId: input.tenantId },
    select: {
      id: true,
      userId: true,
      membershipId: true,
      guest: true,
      membershipCreatedByCode: true,
      removedAt: true,
    },
  })
  if (!join) throw new ShoppingError("NOT_FOUND", "Person not found.")
  if (join.removedAt) return { joinId: join.id, removed: false }
  const membership = await tx.membership.findFirst({
    where: { id: join.membershipId, tenantId: input.tenantId },
    select: { id: true, role: true },
  })
  if (membership) {
    if (membership.role === "OWNER")
      throw new ShoppingError(
        "INVALID_INPUT",
        "The business owner can't be removed here.",
      )
    await tx.membership.update({
      where: { id: membership.id },
      data: join.membershipCreatedByCode
        ? { status: "REMOVED", shoppingTrips: false }
        : { shoppingTrips: false },
    })
  }
  await tx.shoppingCodeJoin.update({
    where: { id: join.id },
    data: { removedAt: input.now, removedByUserId: input.actorUserId },
  })
  if (join.guest)
    await tx.session.updateMany({
      where: { userId: join.userId, expiresAt: { gt: input.now } },
      data: { expiresAt: input.now },
    })
  return { joinId: join.id, removed: true }
}

/** Everyone who joined with this business's codes, newest first. */
export async function listShoppingCodeJoins(
  db: DbClient,
  input: { tenantId: string; codeId?: string },
) {
  const joins = await db.shoppingCodeJoin.findMany({
    where: {
      tenantId: input.tenantId,
      ...(input.codeId ? { codeId: input.codeId } : {}),
    },
    orderBy: { joinedAt: "desc" },
    take: 200,
    select: {
      id: true,
      codeId: true,
      userId: true,
      displayName: true,
      guest: true,
      joinedAt: true,
      lastScanAt: true,
      securedAt: true,
      removedAt: true,
      code: { select: { tokenHint: true, status: true } },
    },
  })
  return joins.map(({ code, ...join }) => ({
    ...join,
    codeHint: code.tokenHint,
    codeStatus: code.status,
    status: join.removedAt
      ? ("REMOVED" as const)
      : join.guest
        ? ("GUEST" as const)
        : ("SECURED" as const),
  }))
}

/** Public shop code (release feature). Modelled now; it stays INACTIVE in the PoC. */
export async function createInactiveShopCode(
  db: DbClient,
  input: { tenantId: string; actorUserId: string },
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  const { row } = await createShoppingCodeRow(
    db,
    { ...input, kind: "SHOP", status: "INACTIVE" },
    env,
  )
  return present(row, env)
}

export type ResolvedShoppingCode = {
  code: {
    id: string
    kind: ShoppingCodeKind
    tokenHint: string
    expiresAt: Date | null
  }
  business: {
    id: string
    name: string
    slug: string
    activeLogo: { id: string; state: string } | null
  }
  grants: readonly string[]
}

/**
 * What a scanned token means. Refuses unknown, revoked, inactive, expired or
 * used-up codes; access codes need the errand switch, shop codes need In-store
 * or Online on (`resolveShopCode` adds the live-storefront check for Online).
 */
export async function resolveShoppingCode(
  db: DbClient,
  token: string,
  now = new Date(),
): Promise<ResolvedShoppingCode> {
  const value = token.trim()
  if (!isShoppingCodeToken(value))
    throw new ShoppingError("CODE_UNKNOWN", "This code isn't recognised.")
  const code = await db.shoppingCode.findUnique({
    where: { tokenHash: hashShoppingCodeToken(value) },
    select: {
      ...shoppingCodeSelect,
      tenant: {
        select: {
          id: true,
          name: true,
          slug: true,
          isActive: true,
          shoppingSetting: {
            select: { enabled: true, inStore: true, online: true },
          },
          activeLogo: { select: { id: true, state: true } },
        },
      },
    },
  })
  if (!code || !code.tenant.isActive)
    throw new ShoppingError("CODE_UNKNOWN", "This code isn't recognised.")
  if (code.status === "REVOKED")
    throw new ShoppingError(
      "CODE_REVOKED",
      "This code was switched off. Ask for a new one.",
    )
  if (code.status !== "ACTIVE")
    throw new ShoppingError("CODE_INACTIVE", "This code isn't active yet.")
  if (code.expiresAt && code.expiresAt.getTime() <= now.getTime())
    throw new ShoppingError(
      "CODE_EXPIRED",
      "This code has expired. Ask for a new one.",
    )
  if (code.maxUses !== null && code.useCount >= code.maxUses)
    throw new ShoppingError(
      "CODE_USED_UP",
      "This code has been used up. Ask for a new one.",
    )
  const setting = code.tenant.shoppingSetting
  // Shop codes open the customer experiences; access codes the errand module.
  if (
    code.kind === "SHOP" &&
    setting?.inStore !== true &&
    setting?.online !== true
  )
    throw new ShoppingError(
      "SHOP_NOT_AVAILABLE",
      `${code.tenant.name} isn't taking orders on ẸwáTrade yet.`,
    )
  if (code.kind === "SHOPPING_ACCESS" && setting?.enabled !== true)
    throw new ShoppingError(
      "SHOPPING_NOT_ENABLED",
      "This business isn't taking shopping trips yet.",
    )
  return {
    code: {
      id: code.id,
      kind: code.kind,
      tokenHint: code.tokenHint,
      expiresAt: code.expiresAt,
    },
    business: {
      id: code.tenant.id,
      name: code.tenant.name,
      slug: code.tenant.slug,
      activeLogo: code.tenant.activeLogo,
    },
    grants: SHOPPING_CODE_GRANTS[code.kind],
  }
}
