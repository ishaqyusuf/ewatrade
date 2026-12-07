import { afterAll, expect, setDefaultTimeout, test } from "bun:test"
import { randomUUID } from "node:crypto"
import type { PrismaClient } from "../../../generated/prisma/client"
import {
  followShop,
  listFollowedShops,
  openFollowedShop,
  unfollowShop,
} from "./follows"
import {
  attachShoppingGuest,
  getShoppingSecureStatus,
  secureShoppingGuestWithProvider,
  startShopperGuest,
} from "./guests"
import { getOrActivateShopCode, setShopExperiences } from "./shop"

setDefaultTimeout(180_000)
/**
 * Guarded: runs against the local QA database only
 * (`RUN_DATABASE_INTEGRATION_TESTS=1`). Throwaway businesses and users are
 * deleted afterwards.
 */
const check =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "1" ? test : test.skip

const cleanup = { tenants: [] as string[], users: [] as string[] }
afterAll(async () => {
  if (process.env.RUN_DATABASE_INTEGRATION_TESTS !== "1") return
  const { prisma } = await import("../../client")
  await prisma.tenant.deleteMany({ where: { id: { in: cleanup.tenants } } })
  await prisma.user.deleteMany({ where: { id: { in: cleanup.users } } })
})

async function shop(db: PrismaClient) {
  const run = randomUUID().slice(0, 8)
  const owner = await db.user.create({
    data: {
      email: `shopper-owner-${run}@example.invalid`,
      name: "Owner",
      ageBand: "ADULT",
    },
    select: { id: true },
  })
  cleanup.users.push(owner.id)
  const tenant = await db.tenant.create({
    data: {
      slug: `shopper-${run}`,
      name: `Shop ${run}`,
      type: "MERCHANT",
      dataClassification: "QA",
      users: { create: { userId: owner.id, role: "OWNER" } },
      shoppingSetting: { create: { inStore: true } },
    },
    select: { id: true, slug: true },
  })
  cleanup.tenants.push(tenant.id)
  const code = await getOrActivateShopCode(db, {
    tenantId: tenant.id,
    actorUserId: owner.id,
  })
  return { tenantId: tenant.id, slug: tenant.slug, ownerId: owner.id, code }
}

async function guest(db: PrismaClient, surface: "app" | "web" = "app") {
  const started = await startShopperGuest(db, {
    surface,
    ageBand: "ADULT",
    installationId: randomUUID(),
  })
  cleanup.users.push(started.userId)
  return started
}

check("guest follows shops; the last opened comes first", async () => {
  const { prisma: db } = await import("../../client")
  const a = await shop(db)
  const b = await shop(db)
  const me = await guest(db)
  // No membership in any business: following grants nothing there.
  expect(await db.membership.count({ where: { userId: me.userId } })).toBe(0)

  const first = await followShop(db, {
    userId: me.userId,
    token: a.code.token,
    source: "SCAN",
  })
  expect(first).toMatchObject({
    alreadyFollowing: false,
    shop: { business: { id: a.tenantId } },
  })
  await followShop(db, {
    userId: me.userId,
    token: b.code.token,
    source: "HANDOFF",
  })
  // Scanning again is idempotent and brings it to the top.
  const again = await followShop(db, {
    userId: me.userId,
    token: a.code.token,
    source: "SCAN",
  })
  expect(again.alreadyFollowing).toBe(true)
  let list = await listFollowedShops(db, { userId: me.userId })
  expect(list.shops.map((s) => s.business.id)).toEqual([a.tenantId, b.tenantId])
  expect(list.lastOpened).toBe(a.tenantId)

  await openFollowedShop(db, { userId: me.userId, businessId: b.tenantId })
  list = await listFollowedShops(db, { userId: me.userId })
  expect(list.lastOpened).toBe(b.tenantId)

  // A shop that switches off stays listed but unavailable, and isn't opened on start.
  await setShopExperiences(db, {
    tenantId: b.tenantId,
    slug: b.slug,
    actorUserId: b.ownerId,
    inStore: false,
  })
  list = await listFollowedShops(db, { userId: me.userId })
  expect(list.shops[0]).toMatchObject({
    business: { id: b.tenantId },
    available: false,
    shop: null,
  })
  expect(list.lastOpened).toBeNull()
  await expect(
    openFollowedShop(db, { userId: me.userId, businessId: b.tenantId }),
  ).rejects.toMatchObject({ code: "SHOP_NOT_AVAILABLE" })

  // Someone else's list is separate.
  const other = await guest(db, "web")
  expect((await listFollowedShops(db, { userId: other.userId })).shops).toEqual(
    [],
  )
  await expect(
    openFollowedShop(db, { userId: other.userId, businessId: a.tenantId }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" })

  expect(
    await unfollowShop(db, { userId: me.userId, businessId: b.tenantId }),
  ).toEqual({ removed: true })
  expect(
    (await listFollowedShops(db, { userId: me.userId })).shops.map(
      (s) => s.business.id,
    ),
  ).toEqual([a.tenantId])
})

check(
  "securing carries a guest's shops to the account without duplicates",
  async () => {
    const { prisma: db } = await import("../../client")
    const a = await shop(db)
    const b = await shop(db)
    const me = await guest(db)
    expect(await getShoppingSecureStatus(db, me.userId)).toMatchObject({
      guest: true,
      secured: false,
    })
    for (const s of [a, b])
      await followShop(db, {
        userId: me.userId,
        token: s.code.token,
        source: "SCAN",
      })

    // The shopper already has an account that follows A.
    const run = randomUUID().slice(0, 8)
    const account = await db.user.create({
      data: {
        email: `shopper-account-${run}@example.invalid`,
        name: "Ada",
        ageBand: "ADULT",
      },
      select: { id: true },
    })
    cleanup.users.push(account.id)
    await followShop(db, {
      userId: account.id,
      token: a.code.token,
      source: "WEB",
    })

    const attached = await attachShoppingGuest(db, {
      guestSessionToken: me.sessionToken,
      accountUserId: account.id,
    })
    expect(attached.alreadyAttached).toBe(false)
    expect(attached.shopTenantIds.sort()).toEqual(
      [a.tenantId, b.tenantId].sort(),
    )
    const follows = await db.shopFollow.findMany({
      where: { tenantId: { in: [a.tenantId, b.tenantId] } },
      select: { userId: true, tenantId: true },
    })
    expect(follows).toHaveLength(2)
    expect(follows.every((f) => f.userId === account.id)).toBe(true)
    // The guest's device session ended; replaying the attach is a no-op.
    const session = await db.session.findUniqueOrThrow({
      where: { token: me.sessionToken },
      select: { expiresAt: true },
    })
    expect(session.expiresAt.getTime()).toBeLessThanOrEqual(Date.now())
    expect(
      await attachShoppingGuest(db, {
        guestSessionToken: me.sessionToken,
        accountUserId: account.id,
      }),
    ).toMatchObject({ alreadyAttached: true })

    // Secure in place: a shopper guest with no access-code join may use Google.
    const inPlace = await guest(db)
    await followShop(db, {
      userId: inPlace.userId,
      token: b.code.token,
      source: "SCAN",
    })
    const sub = `google-${randomUUID()}`
    expect(
      await secureShoppingGuestWithProvider(db, {
        userId: inPlace.userId,
        provider: "google",
        providerAccountId: sub,
        email: `shopper-${run}@example.invalid`,
      }),
    ).toMatchObject({ secured: true, alreadyLinked: false })
    expect(await getShoppingSecureStatus(db, inPlace.userId)).toMatchObject({
      guest: false,
      secured: true,
      providers: ["google"],
    })
    // Same follow, same user: nothing was duplicated.
    expect(
      await db.shopFollow.count({ where: { userId: inPlace.userId } }),
    ).toBe(1)
  },
)
