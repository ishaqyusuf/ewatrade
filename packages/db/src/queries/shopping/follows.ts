import { activeBusinessLogoMarkPath } from "@ewatrade/utils/business-logo"
import type { ShopFollowSource } from "../../../generated/prisma/client"
import type { DbClient } from "../types"
import { ShoppingError } from "./errors"
import { type PresentedShop, presentShop, resolveShopCode } from "./shop"

/**
 * "The app remembers your shop": followed shops per shopper (guest or
 * account), the last opened one first. Following never grants anything in the
 * business; it is the shopper's own list.
 */

type Env = Readonly<Record<string, string | undefined>>

export type FollowedShop = {
  business: PresentedShop["business"]
  /** False when the shop has since switched both experiences off (or closed). */
  available: boolean
  /** Present while available. */
  shop: PresentedShop | null
  source: ShopFollowSource
  followedAt: Date
  lastOpenedAt: Date
}

async function touchFollow(
  db: DbClient,
  input: { userId: string; tenantId: string; source: ShopFollowSource },
  now: Date,
) {
  const existing = await db.shopFollow.findUnique({
    where: {
      userId_tenantId: { userId: input.userId, tenantId: input.tenantId },
    },
    select: { id: true },
  })
  await db.shopFollow.upsert({
    where: {
      userId_tenantId: { userId: input.userId, tenantId: input.tenantId },
    },
    create: {
      userId: input.userId,
      tenantId: input.tenantId,
      source: input.source,
      followedAt: now,
      lastOpenedAt: now,
    },
    update: { lastOpenedAt: now },
  })
  return { alreadyFollowing: Boolean(existing) }
}

/**
 * Scan (or handoff) → follow that shop and make it the last opened one.
 * Idempotent: a repeat scan only moves it to the top.
 */
export async function followShop(
  db: DbClient,
  input: {
    userId: string
    token: string
    source: Exclude<ShopFollowSource, "ORDER">
  },
  env: Env = process.env,
  now = new Date(),
) {
  const { codeId: _codeId, ...shop } = await resolveShopCode(
    db,
    input.token,
    env,
    now,
  )
  const { alreadyFollowing } = await touchFollow(
    db,
    { userId: input.userId, tenantId: shop.business.id, source: input.source },
    now,
  )
  return { shop, alreadyFollowing }
}

/** Creating an order also keeps the shop in the shopper's list. */
export async function followShopForOrder(
  db: DbClient,
  input: { userId: string; tenantId: string },
  now = new Date(),
) {
  return touchFollow(db, { ...input, source: "ORDER" }, now)
}

/** The shopper opened a followed shop (shop switcher): it becomes the last one. */
export async function openFollowedShop(
  db: DbClient,
  input: { userId: string; businessId: string },
  env: Env = process.env,
  now = new Date(),
) {
  const follow = await db.shopFollow.findUnique({
    where: {
      userId_tenantId: { userId: input.userId, tenantId: input.businessId },
    },
    select: { id: true },
  })
  if (!follow)
    throw new ShoppingError(
      "NOT_FOUND",
      "This shop isn't in your list. Scan its code to add it.",
    )
  const shop = await presentShop(db, input.businessId, env)
  await db.shopFollow.update({
    where: { id: follow.id },
    data: { lastOpenedAt: now },
  })
  return { shop }
}

export async function unfollowShop(
  db: DbClient,
  input: { userId: string; businessId: string },
) {
  const removed = await db.shopFollow.deleteMany({
    where: { userId: input.userId, tenantId: input.businessId },
  })
  return { removed: removed.count > 0 }
}

/**
 * The shopper's shops, last opened first; `lastOpened` is the one the app
 * opens on start (null when there is none, or it is no longer available).
 */
export async function listFollowedShops(
  db: DbClient,
  input: { userId: string },
  env: Env = process.env,
) {
  const rows = await db.shopFollow.findMany({
    where: { userId: input.userId },
    orderBy: { lastOpenedAt: "desc" },
    take: 100,
    select: {
      tenantId: true,
      source: true,
      followedAt: true,
      lastOpenedAt: true,
      tenant: {
        select: {
          id: true,
          name: true,
          slug: true,
          currencyCode: true,
          activeLogo: { select: { id: true, state: true } },
        },
      },
    },
  })
  const shops: FollowedShop[] = []
  for (const row of rows) {
    let shop: PresentedShop | null = null
    try {
      shop = await presentShop(db, row.tenantId, env)
    } catch (error) {
      if (!(error instanceof ShoppingError)) throw error
    }
    shops.push({
      business: shop?.business ?? {
        id: row.tenant.id,
        name: row.tenant.name,
        slug: row.tenant.slug,
        currencyCode: row.tenant.currencyCode,
        logoPath: activeBusinessLogoMarkPath(row.tenant.activeLogo),
      },
      available: shop !== null,
      shop,
      source: row.source,
      followedAt: row.followedAt,
      lastOpenedAt: row.lastOpenedAt,
    })
  }
  const last = shops[0]
  return {
    shops,
    lastOpened: last?.available ? last.business.id : null,
  }
}
