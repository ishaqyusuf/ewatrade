import { afterAll, expect, setDefaultTimeout, test } from "bun:test"
import { randomUUID } from "node:crypto"
import type { PrismaClient } from "../../../generated/prisma/client"
import {
  createInactiveShopCode,
  getOrCreateShoppingAccessCode,
  listShoppingCodeJoins,
  reissueShoppingAccessCode,
  resolveShoppingCode,
} from "./codes"
import {
  attachShoppingGuest,
  completeShoppingSecureChallenge,
  getShoppingSecureStatus,
  joinShoppingAsAccount,
  joinShoppingAsGuest,
  secureShoppingGuestWithProvider,
  startShoppingSecureChallenge,
} from "./guests"
import { createShoppingMall } from "./malls"
import { openShoppingTrip } from "./trips"

setDefaultTimeout(180_000)
/**
 * Guarded: local QA database only (`RUN_DATABASE_INTEGRATION_TESTS=1`,
 * `DEV_PROFILE=local`, `APP_ENV=local` for the fixed local codes). Creates
 * throwaway businesses and users and deletes them.
 */
const check =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "1" ? test : test.skip

const cleanup = { tenants: [] as string[], users: new Set<string>() }
afterAll(async () => {
  if (process.env.RUN_DATABASE_INTEGRATION_TESTS !== "1") return
  const { prisma } = await import("../../client")
  await prisma.tenant.deleteMany({ where: { id: { in: cleanup.tenants } } })
  await prisma.user.deleteMany({ where: { id: { in: [...cleanup.users] } } })
})

async function business(db: PrismaClient, enabled = true) {
  const run = randomUUID().slice(0, 8)
  const owner = await db.user.create({
    data: {
      email: `shopping-owner-${run}@example.invalid`,
      name: "Owner",
      ageBand: "ADULT",
    },
    select: { id: true },
  })
  cleanup.users.add(owner.id)
  const tenant = await db.tenant.create({
    data: {
      slug: `shopping-join-${run}`,
      name: `Shopping join ${run}`,
      type: "MERCHANT",
      dataClassification: "QA",
      users: { create: { userId: owner.id, role: "OWNER" } },
      shoppingSetting: { create: { enabled } },
    },
    select: { id: true },
  })
  cleanup.tenants.push(tenant.id)
  return { tenantId: tenant.id, ownerId: owner.id }
}

const guestInput = (token: string, installationId?: string) => ({
  token,
  installationId,
  displayName: "Musa",
  ageBand: "ADULT" as const,
})

check(
  "code refusals: unknown, revoked, disabled business, inactive shop code, expired, used up",
  async () => {
    const { prisma: db } = await import("../../client")
    const shop = await business(db)
    await expect(resolveShoppingCode(db, "x".repeat(43))).rejects.toMatchObject(
      { code: "CODE_UNKNOWN" },
    )
    await expect(resolveShoppingCode(db, "not a token")).rejects.toMatchObject({
      code: "CODE_UNKNOWN",
    })

    const first = await getOrCreateShoppingAccessCode(db, {
      tenantId: shop.tenantId,
      actorUserId: shop.ownerId,
    })
    // Asking again shows the same code (the token is derived, not stored).
    expect(
      (
        await getOrCreateShoppingAccessCode(db, {
          tenantId: shop.tenantId,
          actorUserId: shop.ownerId,
        })
      ).token,
    ).toBe(first.token)
    expect(await resolveShoppingCode(db, first.token)).toMatchObject({
      code: { kind: "SHOPPING_ACCESS" },
      grants: ["shopping.trips"],
    })

    const second = await reissueShoppingAccessCode(db, {
      tenantId: shop.tenantId,
      actorUserId: shop.ownerId,
      maxUses: 1,
    })
    await expect(resolveShoppingCode(db, first.token)).rejects.toMatchObject({
      code: "CODE_REVOKED",
    })
    await joinShoppingAsGuest(db, guestInput(second.token))
    await expect(resolveShoppingCode(db, second.token)).rejects.toMatchObject({
      code: "CODE_USED_UP",
    })

    const expiring = await reissueShoppingAccessCode(db, {
      tenantId: shop.tenantId,
      actorUserId: shop.ownerId,
      expiresAt: new Date(Date.now() - 1000),
    })
    await expect(resolveShoppingCode(db, expiring.token)).rejects.toMatchObject(
      { code: "CODE_EXPIRED" },
    )

    const shopCode = await createInactiveShopCode(db, {
      tenantId: shop.tenantId,
      actorUserId: shop.ownerId,
    })
    await expect(resolveShoppingCode(db, shopCode.token)).rejects.toMatchObject(
      { code: "CODE_INACTIVE" },
    )

    const off = await business(db, false)
    const offCode = await getOrCreateShoppingAccessCode(db, {
      tenantId: off.tenantId,
      actorUserId: off.ownerId,
    })
    await expect(resolveShoppingCode(db, offCode.token)).rejects.toMatchObject({
      code: "SHOPPING_NOT_ENABLED",
    })
    await expect(
      joinShoppingAsGuest(db, guestInput(offCode.token)),
    ).rejects.toMatchObject({ code: "SHOPPING_NOT_ENABLED" })
  },
)

check(
  "guest join grants only shopping.trips, re-scan is idempotent, revoke ends unsecured guests only",
  async () => {
    const { prisma: db } = await import("../../client")
    const shop = await business(db)
    const code = await getOrCreateShoppingAccessCode(db, {
      tenantId: shop.tenantId,
      actorUserId: shop.ownerId,
    })
    const install = `install-${randomUUID()}`
    const joined = await joinShoppingAsGuest(
      db,
      guestInput(code.token, install),
    )
    cleanup.users.add(joined.userId)
    const membership = await db.membership.findUniqueOrThrow({
      where: { id: joined.membershipId },
      select: {
        role: true,
        status: true,
        staffAccessMode: true,
        shoppingTrips: true,
        catalogEditor: true,
        staffStoreAssignments: { select: { id: true } },
      },
    })
    expect(membership).toEqual({
      role: "MEMBER",
      status: "ACTIVE",
      staffAccessMode: "SCOPED",
      shoppingTrips: true,
      catalogEditor: false,
      staffStoreAssignments: [],
    })

    // Same phone scans again: same guest, no second user or membership.
    const again = await joinShoppingAsGuest(db, guestInput(code.token, install))
    expect(again).toMatchObject({
      reused: true,
      userId: joined.userId,
      membershipId: joined.membershipId,
    })
    expect(again.sessionToken).not.toBe(joined.sessionToken)
    expect(
      await db.membership.count({
        where: { tenantId: shop.tenantId, role: "MEMBER" },
      }),
    ).toBe(1)

    // A second runner secures access in place with email (+ password).
    const other = await joinShoppingAsGuest(
      db,
      guestInput(code.token, `install-${randomUUID()}`),
    )
    cleanup.users.add(other.userId)
    const email = `runner-${randomUUID().slice(0, 8)}@example.invalid`
    const issued = await startShoppingSecureChallenge(db, {
      userId: other.userId,
      channel: "email",
      address: email,
      network: "local",
    })
    await expect(
      completeShoppingSecureChallenge(db, {
        userId: other.userId,
        channel: "email",
        address: email,
        code: issued.code === "000000" ? "111111" : "000000",
      }),
    ).rejects.toMatchObject({ code: "VERIFICATION_FAILED" })
    await completeShoppingSecureChallenge(db, {
      userId: other.userId,
      channel: "email",
      address: email,
      code: issued.code,
      passwordHash: "hash-from-auth",
    })
    expect(await getShoppingSecureStatus(db, other.userId)).toEqual({
      guest: false,
      secured: true,
      email,
      phone: null,
      hasPassword: true,
      providers: [],
    })
    // The address now belongs to an account: another guest is told to sign in instead.
    await expect(
      startShoppingSecureChallenge(db, {
        userId: joined.userId,
        channel: "email",
        address: email,
        network: "local",
      }),
    ).rejects.toMatchObject({ code: "ACCOUNT_EXISTS" })

    const people = await listShoppingCodeJoins(db, { tenantId: shop.tenantId })
    expect(people.map((person) => person.status).sort()).toEqual([
      "GUEST",
      "SECURED",
    ])

    // Reissue: the unsecured guest loses access and its sessions end; the secured one keeps it.
    await reissueShoppingAccessCode(db, {
      tenantId: shop.tenantId,
      actorUserId: shop.ownerId,
    })
    expect(
      (
        await db.membership.findUniqueOrThrow({
          where: { id: joined.membershipId },
          select: { status: true },
        })
      ).status,
    ).toBe("REMOVED")
    expect(
      await db.session.count({
        where: { userId: joined.userId, expiresAt: { gt: new Date() } },
      }),
    ).toBe(0)
    expect(
      await db.membership.findUniqueOrThrow({
        where: { id: other.membershipId },
        select: { status: true, shoppingTrips: true },
      }),
    ).toEqual({ status: "ACTIVE", shoppingTrips: true })
  },
)

check(
  "attach moves a guest's membership and trips to an account without duplicates; replays are no-ops",
  async () => {
    const { prisma: db } = await import("../../client")
    const shop = await business(db)
    const code = await getOrCreateShoppingAccessCode(db, {
      tenantId: shop.tenantId,
      actorUserId: shop.ownerId,
    })
    const guest = await joinShoppingAsGuest(
      db,
      guestInput(code.token, `install-${randomUUID()}`),
    )
    cleanup.users.add(guest.userId)
    const mall = (
      await createShoppingMall(db, {
        tenantId: shop.tenantId,
        name: "Jabi Lake",
        actorUserId: guest.userId,
      })
    ).mall
    const { trip } = await openShoppingTrip(db, {
      tenantId: shop.tenantId,
      mallId: mall.id,
      shopperUserId: guest.userId,
      currencyCode: "NGN",
    })

    // The runner already has an account that is a cashier here.
    const account = await db.user.create({
      data: {
        email: `runner-${randomUUID()}@example.invalid`,
        name: "Musa",
        ageBand: "ADULT",
      },
      select: { id: true },
    })
    cleanup.users.add(account.id)
    const cashier = await db.membership.create({
      data: { tenantId: shop.tenantId, userId: account.id, role: "CASHIER" },
      select: { id: true },
    })

    const attached = await attachShoppingGuest(db, {
      guestSessionToken: guest.sessionToken,
      accountUserId: account.id,
    })
    expect(attached).toMatchObject({ attached: 1, alreadyAttached: false })
    expect(
      await db.membership.findMany({
        where: { tenantId: shop.tenantId, userId: account.id },
        select: { id: true, role: true, shoppingTrips: true },
      }),
    ).toEqual([{ id: cashier.id, role: "CASHIER", shoppingTrips: true }])
    expect(
      (
        await db.membership.findUniqueOrThrow({
          where: { id: guest.membershipId },
          select: { status: true },
        })
      ).status,
    ).toBe("REMOVED")
    expect(
      (
        await db.shoppingTrip.findUniqueOrThrow({
          where: { id: trip.id },
          select: { shopperUserId: true },
        })
      ).shopperUserId,
    ).toBe(account.id)
    expect(
      await db.shoppingCodeJoin.findMany({
        where: { tenantId: shop.tenantId },
        select: {
          userId: true,
          guest: true,
          guestUserId: true,
          membershipCreatedByCode: true,
        },
      }),
    ).toEqual([
      {
        userId: account.id,
        guest: false,
        guestUserId: guest.userId,
        membershipCreatedByCode: false,
      },
    ])
    expect(
      await db.session.count({
        where: { userId: guest.userId, expiresAt: { gt: new Date() } },
      }),
    ).toBe(0)

    // Replay with the same token and account changes nothing; another account is refused.
    expect(
      await attachShoppingGuest(db, {
        guestSessionToken: guest.sessionToken,
        accountUserId: account.id,
      }),
    ).toMatchObject({ alreadyAttached: true })
    await expect(
      attachShoppingGuest(db, {
        guestSessionToken: guest.sessionToken,
        accountUserId: shop.ownerId,
      }),
    ).rejects.toMatchObject({ code: "NOT_A_GUEST" })

    // Scanning again while signed in is idempotent too.
    expect(
      await joinShoppingAsAccount(db, {
        token: code.token,
        userId: account.id,
      }),
    ).toMatchObject({ alreadyJoined: true, membershipId: cashier.id })
    expect(
      await db.membership.count({
        where: { tenantId: shop.tenantId, userId: account.id },
      }),
    ).toBe(1)
  },
)

check(
  "a guest with no account becomes the account: membership moves to a fresh account on attach",
  async () => {
    const { prisma: db } = await import("../../client")
    const shop = await business(db)
    const code = await getOrCreateShoppingAccessCode(db, {
      tenantId: shop.tenantId,
      actorUserId: shop.ownerId,
    })
    const guest = await joinShoppingAsGuest(db, guestInput(code.token))
    cleanup.users.add(guest.userId)
    const fresh = await db.user.create({
      data: {
        email: `fresh-${randomUUID()}@example.invalid`,
        name: "Fresh",
        ageBand: "ADULT",
      },
      select: { id: true },
    })
    cleanup.users.add(fresh.id)
    await attachShoppingGuest(db, {
      guestSessionToken: guest.sessionToken,
      accountUserId: fresh.id,
    })
    expect(
      await db.membership.findUniqueOrThrow({
        where: { id: guest.membershipId },
        select: { userId: true, status: true, role: true, shoppingTrips: true },
      }),
    ).toEqual({
      userId: fresh.id,
      status: "ACTIVE",
      role: "MEMBER",
      shoppingTrips: true,
    })
  },
)

check(
  "Google/Apple secure in place: links the identity, takes the email, refuses a taken one",
  async () => {
    const { prisma: db } = await import("../../client")
    const shop = await business(db)
    const code = await getOrCreateShoppingAccessCode(db, {
      tenantId: shop.tenantId,
      actorUserId: shop.ownerId,
    })
    const run = randomUUID()
    const guest = await joinShoppingAsGuest(db, guestInput(code.token))
    cleanup.users.add(guest.userId)
    const email = `runner-${run}@example.invalid`
    const first = await secureShoppingGuestWithProvider(db, {
      userId: guest.userId,
      provider: "google",
      providerAccountId: `google-${run}`,
      email,
    })
    expect(first).toMatchObject({ secured: true, alreadyLinked: false })
    // Replay is a no-op.
    expect(
      await secureShoppingGuestWithProvider(db, {
        userId: guest.userId,
        provider: "google",
        providerAccountId: `google-${run}`,
        email,
      }),
    ).toMatchObject({ alreadyLinked: true })
    expect(await getShoppingSecureStatus(db, guest.userId)).toMatchObject({
      guest: false,
      secured: true,
      email,
      providers: ["google"],
    })
    expect(
      await db.account.count({
        where: { provider: "google", providerAccountId: `google-${run}` },
      }),
    ).toBe(1)

    // A second guest cannot take the same Google identity or its email.
    const other = await joinShoppingAsGuest(db, guestInput(code.token))
    cleanup.users.add(other.userId)
    await expect(
      secureShoppingGuestWithProvider(db, {
        userId: other.userId,
        provider: "google",
        providerAccountId: `google-${run}`,
        email,
      }),
    ).rejects.toMatchObject({ code: "ACCOUNT_EXISTS" })
    await expect(
      secureShoppingGuestWithProvider(db, {
        userId: other.userId,
        provider: "apple",
        providerAccountId: `apple-${run}`,
        email,
      }),
    ).rejects.toMatchObject({ code: "ACCOUNT_EXISTS" })
    // Apple without a shared email cannot secure a placeholder account.
    await expect(
      secureShoppingGuestWithProvider(db, {
        userId: other.userId,
        provider: "apple",
        providerAccountId: `apple-${run}`,
        email: null,
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" })
    // Not a code joiner → refused.
    await expect(
      secureShoppingGuestWithProvider(db, {
        userId: shop.ownerId,
        provider: "google",
        providerAccountId: `google-owner-${run}`,
        email: `owner-${run}@example.invalid`,
      }),
    ).rejects.toMatchObject({ code: "NOT_A_GUEST" })
  },
)
