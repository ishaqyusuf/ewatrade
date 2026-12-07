import {
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from "node:crypto"
import type {
  AccountAgeBand,
  Prisma,
  PrismaClient,
} from "../../../generated/prisma/client"
import { recordLegalAcceptance } from "../account-privacy"
import { shouldUseFixedMobileOwnerOtp } from "../mobile-otp-development-policy"
import { runInOwnTransaction } from "../own-transaction"
import { consumePhoneOtpSendBudget, normalizeAuthPhone } from "../phone-auth"
import { isLocalPhoneAuth } from "../phone-auth-profile"
import { phoneAuthDigest } from "../phone-otp-identifier"
import type { DbClient } from "../types"
import { resolveShoppingCode } from "./codes"
import { ShoppingError } from "./errors"

type Tx = Prisma.TransactionClient

/**
 * Guest accounts are ordinary Users with a non-deliverable placeholder email
 * and an ordinary mobile Session, bound to one phone by its token. They hold a
 * shopping-only Membership (MEMBER, SCOPED, no Store, shopping.trips).
 */
export const SHOPPING_GUEST_EMAIL_DOMAIN = "shopping-guest.ewatrade.invalid"
const PLACEHOLDER_EMAIL = /@(shopping-guest|phone)\.ewatrade\.invalid$/
const SESSION_TTL_DAYS = 90
const ELIGIBLE_AGE_BANDS: readonly AccountAgeBand[] = [
  "AGE_13_TO_15",
  "AGE_16_TO_17",
  "ADULT",
]

export function isShoppingGuestEmail(email: string) {
  return email.endsWith(`@${SHOPPING_GUEST_EMAIL_DOMAIN}`)
}

function displayNameOf(value: string | null | undefined) {
  const name = value?.trim().replace(/\s+/g, " ") || ""
  if (name.length > 80)
    throw new ShoppingError(
      "INVALID_INPUT",
      "Keep your name under 80 characters.",
    )
  return name
}

async function createDeviceSession(tx: Tx, userId: string, now: Date) {
  const expiresAt = new Date(now.getTime() + SESSION_TTL_DAYS * 86_400_000)
  return tx.session.create({
    data: { token: randomBytes(32).toString("hex"), userId, expiresAt },
    select: { token: true, expiresAt: true },
  })
}

async function lockCode(tx: Tx, codeId: string) {
  await tx.$queryRaw`SELECT "id" FROM "ShoppingCode" WHERE "id" = ${codeId} FOR UPDATE`
}

async function resolveAccessCode(tx: Tx, token: string, now: Date) {
  const resolved = await resolveShoppingCode(tx, token, now)
  if (resolved.code.kind !== "SHOPPING_ACCESS")
    throw new ShoppingError(
      "CODE_WRONG_KIND",
      "This is a shop code. Shopping at businesses is coming soon.",
    )
  return resolved
}

export type ShoppingGuestJoinResult = {
  /** Bearer session token for this phone only. */
  sessionToken: string
  expiresAt: Date
  userId: string
  membershipId: string
  joinId: string
  /** The same phone scanned before: same guest, no new membership. */
  reused: boolean
  business: { id: string; name: string; slug: string }
}

/**
 * Scan without signing in. A repeat scan from the same install reuses that
 * guest instead of creating a second account or membership.
 */
export async function joinShoppingAsGuest(
  db: PrismaClient,
  input: {
    token: string
    installationId?: string | null
    displayName?: string | null
    ageBand: AccountAgeBand
    /** Present only when a legal publication is in force (checked by the API). */
    legalVersion?: string | null
  },
  now = new Date(),
): Promise<ShoppingGuestJoinResult> {
  if (!ELIGIBLE_AGE_BANDS.includes(input.ageBand))
    throw new ShoppingError("AGE_REQUIRED", "Choose an eligible age range.")
  const installationId = input.installationId?.trim() || null
  if (installationId && !/^[A-Za-z0-9_-]{8,128}$/.test(installationId))
    throw new ShoppingError("INVALID_INPUT", "Invalid installation id.")
  const name = displayNameOf(input.displayName) || "Shopper"
  return runInOwnTransaction(db, async (tx) => {
    const resolved = await resolveAccessCode(tx, input.token, now)
    await lockCode(tx, resolved.code.id)
    const business = {
      id: resolved.business.id,
      name: resolved.business.name,
      slug: resolved.business.slug,
    }
    if (installationId) {
      const earlier = await tx.shoppingCodeJoin.findFirst({
        where: {
          codeId: resolved.code.id,
          installationId,
          removedAt: null,
        },
        orderBy: { joinedAt: "desc" },
        select: { id: true, userId: true, membershipId: true, guest: true },
      })
      if (earlier && !earlier.guest)
        throw new ShoppingError(
          "ACCOUNT_EXISTS",
          "Access on this phone is already secured. Sign in with that account.",
        )
      if (earlier) {
        await tx.shoppingCodeJoin.update({
          where: { id: earlier.id },
          data: { lastScanAt: now },
        })
        const session = await createDeviceSession(tx, earlier.userId, now)
        return {
          sessionToken: session.token,
          expiresAt: session.expiresAt,
          userId: earlier.userId,
          membershipId: earlier.membershipId,
          joinId: earlier.id,
          reused: true,
          business,
        }
      }
    }
    const user = await tx.user.create({
      data: {
        // Internal non-deliverable identity; never claims email ownership.
        email: `${randomUUID()}@${SHOPPING_GUEST_EMAIL_DOMAIN}`,
        emailVerified: false,
        name,
        displayName: name,
        ageBand: input.ageBand,
        ageDeclaredAt: now,
        metadata: { shoppingGuest: { codeId: resolved.code.id } },
      },
      select: { id: true },
    })
    if (input.legalVersion)
      await recordLegalAcceptance(tx, {
        userId: user.id,
        version: input.legalVersion,
        surface: "mobile",
      })
    const membership = await tx.membership.create({
      data: {
        tenantId: business.id,
        userId: user.id,
        role: "MEMBER",
        status: "ACTIVE",
        staffAccessMode: "SCOPED",
        shoppingTrips: true,
        acceptedAt: now,
      },
      select: { id: true },
    })
    const join = await tx.shoppingCodeJoin.create({
      data: {
        tenantId: business.id,
        codeId: resolved.code.id,
        userId: user.id,
        membershipId: membership.id,
        guest: true,
        guestUserId: user.id,
        installationId,
        membershipCreatedByCode: true,
        displayName: name,
        joinedAt: now,
        lastScanAt: now,
      },
      select: { id: true },
    })
    await tx.shoppingCode.update({
      where: { id: resolved.code.id },
      data: { useCount: { increment: 1 } },
    })
    const session = await createDeviceSession(tx, user.id, now)
    return {
      sessionToken: session.token,
      expiresAt: session.expiresAt,
      userId: user.id,
      membershipId: membership.id,
      joinId: join.id,
      reused: false,
      business,
    }
  })
}

export type ShopperGuestSurface = "app" | "web"

/**
 * A guest shopper for one phone (app) or one browser (web): an ordinary User
 * with a placeholder email and a device-only bearer session, no business
 * membership. It follows shops and holds in-store orders until secured. A lost
 * token means a new guest; the install/browser id is never used to reclaim one.
 */
export async function startShopperGuest(
  db: PrismaClient,
  input: {
    surface: ShopperGuestSurface
    ageBand: AccountAgeBand
    installationId?: string | null
    displayName?: string | null
    legalVersion?: string | null
  },
  now = new Date(),
) {
  if (!ELIGIBLE_AGE_BANDS.includes(input.ageBand))
    throw new ShoppingError("AGE_REQUIRED", "Choose an eligible age range.")
  const installationId = input.installationId?.trim() || null
  if (installationId && !/^[A-Za-z0-9_-]{8,128}$/.test(installationId))
    throw new ShoppingError("INVALID_INPUT", "Invalid installation id.")
  const name = displayNameOf(input.displayName) || "Shopper"
  return runInOwnTransaction(db, async (tx) => {
    const user = await tx.user.create({
      data: {
        email: `${randomUUID()}@${SHOPPING_GUEST_EMAIL_DOMAIN}`,
        emailVerified: false,
        name,
        displayName: name,
        ageBand: input.ageBand,
        ageDeclaredAt: now,
        metadata: {
          shopperGuest: { surface: input.surface, installationId },
        },
      },
      select: { id: true },
    })
    if (input.legalVersion)
      await recordLegalAcceptance(tx, {
        userId: user.id,
        version: input.legalVersion,
        surface: input.surface === "web" ? "web" : "mobile",
      })
    const session = await createDeviceSession(tx, user.id, now)
    return {
      sessionToken: session.token,
      expiresAt: session.expiresAt,
      userId: user.id,
    }
  })
}

/**
 * Someone who may use "Keep access on any phone": joined with an access code,
 * follows a shop, has an in-store order, or is still a placeholder guest.
 */
async function isShoppingParticipant(
  tx: DbClient,
  user: { id: string; email: string },
) {
  if (isShoppingGuestEmail(user.email)) return true
  const [joined, follow, order] = await Promise.all([
    tx.shoppingCodeJoin.findFirst({
      where: { userId: user.id, removedAt: null },
      select: { id: true },
    }),
    tx.shopFollow.findFirst({
      where: { userId: user.id },
      select: { id: true },
    }),
    tx.shopOrder.findFirst({
      where: { shopperUserId: user.id },
      select: { id: true },
    }),
  ])
  return Boolean(joined || follow || order)
}

async function requireEligibleAccount(tx: Tx, userId: string) {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, displayName: true, ageBand: true },
  })
  if (!user) throw new ShoppingError("NOT_FOUND", "Account not found.")
  if (!ELIGIBLE_AGE_BANDS.includes(user.ageBand))
    throw new ShoppingError(
      "AGE_REQUIRED",
      "Confirm your age range in your account before joining.",
    )
  return user
}

/**
 * Give an account shopping.trips in a business without duplicating its
 * membership. Returns the membership and whether the code created it.
 */
async function grantShoppingMembership(
  tx: Tx,
  input: { tenantId: string; userId: string },
  now: Date,
) {
  const existing = await tx.membership.findUnique({
    where: {
      tenantId_userId: { tenantId: input.tenantId, userId: input.userId },
    },
    select: { id: true, status: true, role: true, shoppingTrips: true },
  })
  if (!existing) {
    const created = await tx.membership.create({
      data: {
        tenantId: input.tenantId,
        userId: input.userId,
        role: "MEMBER",
        status: "ACTIVE",
        staffAccessMode: "SCOPED",
        shoppingTrips: true,
        acceptedAt: now,
      },
      select: { id: true },
    })
    return { membershipId: created.id, createdByCode: true }
  }
  if (existing.status === "SUSPENDED")
    throw new ShoppingError(
      "MEMBERSHIP_SUSPENDED",
      "Your access to this business is paused. Ask the owner.",
    )
  if (existing.status === "INVITED")
    throw new ShoppingError(
      "INVALID_INPUT",
      "Accept your staff invitation to this business first.",
    )
  if (existing.status === "REMOVED") {
    // Back in through the code: shopping only, never the old staff role.
    await tx.membership.update({
      where: { id: existing.id },
      data: {
        status: "ACTIVE",
        role: "MEMBER",
        staffAccessMode: "SCOPED",
        shoppingTrips: true,
        acceptedAt: now,
      },
    })
    return { membershipId: existing.id, createdByCode: true }
  }
  if (!existing.shoppingTrips)
    await tx.membership.update({
      where: { id: existing.id },
      data: { shoppingTrips: true },
    })
  return { membershipId: existing.id, createdByCode: false }
}

/** Scan while signed in: join this account (after the app confirms). Idempotent. */
export async function joinShoppingAsAccount(
  db: PrismaClient,
  input: { token: string; userId: string },
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    const resolved = await resolveAccessCode(tx, input.token, now)
    await lockCode(tx, resolved.code.id)
    const user = await requireEligibleAccount(tx, input.userId)
    const grant = await grantShoppingMembership(
      tx,
      { tenantId: resolved.business.id, userId: user.id },
      now,
    )
    const earlier = await tx.shoppingCodeJoin.findUnique({
      where: {
        codeId_userId: { codeId: resolved.code.id, userId: user.id },
      },
      select: { id: true, membershipCreatedByCode: true },
    })
    const join = earlier
      ? await tx.shoppingCodeJoin.update({
          where: { id: earlier.id },
          data: {
            membershipId: grant.membershipId,
            guest: false,
            lastScanAt: now,
            removedAt: null,
            removedByUserId: null,
            securedAt: now,
            membershipCreatedByCode:
              earlier.membershipCreatedByCode || grant.createdByCode,
          },
          select: { id: true },
        })
      : await tx.shoppingCodeJoin.create({
          data: {
            tenantId: resolved.business.id,
            codeId: resolved.code.id,
            userId: user.id,
            membershipId: grant.membershipId,
            guest: false,
            membershipCreatedByCode: grant.createdByCode,
            displayName: user.displayName || user.name || "Shopper",
            joinedAt: now,
            lastScanAt: now,
            securedAt: now,
          },
          select: { id: true },
        })
    if (!earlier)
      await tx.shoppingCode.update({
        where: { id: resolved.code.id },
        data: { useCount: { increment: 1 } },
      })
    return {
      joinId: join.id,
      membershipId: grant.membershipId,
      alreadyJoined: Boolean(earlier),
      business: {
        id: resolved.business.id,
        name: resolved.business.name,
        slug: resolved.business.slug,
      },
    }
  })
}

/**
 * Secure access by signing in to an existing (or newly created) account: the
 * guest's membership, joins and every trip and record it made move to that
 * account, without a second membership. The guest's device sessions end.
 * Replaying with the same guest token and account is a no-op.
 */
export async function attachShoppingGuest(
  db: PrismaClient,
  input: { guestSessionToken: string; accountUserId: string },
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    const session = await tx.session.findUnique({
      where: { token: input.guestSessionToken },
      select: {
        userId: true,
        user: { select: { email: true, metadata: true } },
      },
    })
    const notGuest = new ShoppingError(
      "NOT_A_GUEST",
      "This phone has no guest shopping access to keep.",
    )
    if (!session) throw notGuest
    const guestUserId = session.userId
    const already = {
      attached: 0,
      tenantIds: [] as string[],
      shopTenantIds: [] as string[],
      alreadyAttached: true,
    }
    if (guestUserId === input.accountUserId) return already
    const attachedTo = readAttachedTo(session.user.metadata)
    if (attachedTo === input.accountUserId) return already
    if (attachedTo || !isShoppingGuestEmail(session.user.email)) throw notGuest
    await requireEligibleAccount(tx, input.accountUserId)
    const joins = await tx.shoppingCodeJoin.findMany({
      where: { userId: guestUserId, removedAt: null },
      select: { id: true, tenantId: true, codeId: true, membershipId: true },
    })
    const shopperTenants = await moveShopperRecords(tx, {
      from: guestUserId,
      to: input.accountUserId,
    })
    if (!joins.length && !shopperTenants.length) throw notGuest
    for (const join of joins) {
      const account = await tx.membership.findUnique({
        where: {
          tenantId_userId: {
            tenantId: join.tenantId,
            userId: input.accountUserId,
          },
        },
        select: { id: true },
      })
      let membershipId = join.membershipId
      let createdByCode = true
      if (account) {
        const grant = await grantShoppingMembership(
          tx,
          { tenantId: join.tenantId, userId: input.accountUserId },
          now,
        )
        membershipId = grant.membershipId
        createdByCode = grant.createdByCode
        await tx.membership.updateMany({
          where: { id: join.membershipId, tenantId: join.tenantId },
          data: { status: "REMOVED", shoppingTrips: false },
        })
      } else {
        await tx.membership.update({
          where: { id: join.membershipId },
          data: { userId: input.accountUserId },
        })
      }
      const accountJoin = await tx.shoppingCodeJoin.findUnique({
        where: {
          codeId_userId: { codeId: join.codeId, userId: input.accountUserId },
        },
        select: { id: true },
      })
      const secured = {
        membershipId,
        guest: false,
        securedAt: now,
        removedAt: null,
        membershipCreatedByCode: createdByCode,
      }
      if (accountJoin) {
        await tx.shoppingCodeJoin.update({
          where: { id: accountJoin.id },
          data: { ...secured, guestUserId },
        })
        await tx.shoppingCodeJoin.delete({ where: { id: join.id } })
      } else
        await tx.shoppingCodeJoin.update({
          where: { id: join.id },
          data: { ...secured, userId: input.accountUserId },
        })
      await moveShoppingRecords(tx, {
        tenantId: join.tenantId,
        from: guestUserId,
        to: input.accountUserId,
      })
    }
    await tx.session.updateMany({
      where: { userId: guestUserId, expiresAt: { gt: now } },
      data: { expiresAt: now },
    })
    await tx.user.update({
      where: { id: guestUserId },
      data: {
        metadata: {
          ...(isRecord(session.user.metadata) ? session.user.metadata : {}),
          shoppingAttachedTo: input.accountUserId,
          shoppingAttachedAt: now.toISOString(),
        },
      },
    })
    return {
      attached: joins.length,
      tenantIds: [
        ...new Set([...joins.map((join) => join.tenantId), ...shopperTenants]),
      ],
      /** Shops followed or ordered from as a guest, now on the account. */
      shopTenantIds: shopperTenants,
      alreadyAttached: false,
    }
  })
}

function isRecord(value: unknown): value is Record<string, Prisma.JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
function readAttachedTo(metadata: unknown) {
  if (!isRecord(metadata)) return null
  const value = metadata.shoppingAttachedTo
  return typeof value === "string" ? value : null
}

async function moveShoppingRecords(
  tx: Tx,
  input: { tenantId: string; from: string; to: string },
) {
  const { tenantId, from, to } = input
  await tx.shoppingTrip.updateMany({
    where: { tenantId, shopperUserId: from },
    data: { shopperUserId: to },
  })
  await tx.shoppingTripLine.updateMany({
    where: { tenantId, createdByUserId: from },
    data: { createdByUserId: to },
  })
  await tx.shoppingPrice.updateMany({
    where: { tenantId, recordedByUserId: from },
    data: { recordedByUserId: to },
  })
  await tx.shoppingMall.updateMany({
    where: { tenantId, createdByUserId: from },
    data: { createdByUserId: to },
  })
  await tx.shoppingProduct.updateMany({
    where: { tenantId, createdByUserId: from },
    data: { createdByUserId: to },
  })
  await tx.shoppingPhoto.updateMany({
    where: { tenantId, createdByUserId: from },
    data: { createdByUserId: to },
  })
  await tx.shoppingTripEvent.updateMany({
    where: { tenantId, actorUserId: from },
    data: { actorUserId: to },
  })
  await tx.shoppingTripCommand.updateMany({
    where: { tenantId, actorUserId: from },
    data: { actorUserId: to },
  })
}

/**
 * Moves a guest's followed shops and in-store orders to the account. A shop
 * both follow stays one follow (the later opening wins). Returns the shops.
 */
async function moveShopperRecords(tx: Tx, input: { from: string; to: string }) {
  const follows = await tx.shopFollow.findMany({
    where: { userId: input.from },
    select: { id: true, tenantId: true, lastOpenedAt: true },
  })
  for (const follow of follows) {
    const existing = await tx.shopFollow.findUnique({
      where: {
        userId_tenantId: { userId: input.to, tenantId: follow.tenantId },
      },
      select: { id: true, lastOpenedAt: true },
    })
    if (existing) {
      if (follow.lastOpenedAt > existing.lastOpenedAt)
        await tx.shopFollow.update({
          where: { id: existing.id },
          data: { lastOpenedAt: follow.lastOpenedAt },
        })
      await tx.shopFollow.delete({ where: { id: follow.id } })
    } else
      await tx.shopFollow.update({
        where: { id: follow.id },
        data: { userId: input.to },
      })
  }
  const orders = await tx.shopOrder.findMany({
    where: { shopperUserId: input.from },
    select: { tenantId: true },
  })
  await tx.shopOrder.updateMany({
    where: { shopperUserId: input.from },
    data: { shopperUserId: input.to },
  })
  await tx.shopOrderCommand.updateMany({
    where: { actorUserId: input.from },
    data: { actorUserId: input.to },
  })
  return [
    ...new Set([
      ...follows.map((follow) => follow.tenantId),
      ...orders.map((order) => order.tenantId),
    ]),
  ]
}

// ── Secure in place: the guest account itself gains an email or WhatsApp number ──

type SecureChannel = "email" | "phone"
const TRANSACTION = {
  isolationLevel: "Serializable" as const,
  maxWait: 10_000,
  timeout: 30_000,
}

function challengeIdentifier(
  channel: SecureChannel,
  userId: string,
  address: string,
) {
  return `shopping-secure:${channel}:${phoneAuthDigest(JSON.stringify([userId, address]))}`
}

function normalizeEmail(value: string) {
  const email = value.trim().toLowerCase()
  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    PLACEHOLDER_EMAIL.test(email)
  )
    throw new ShoppingError("INVALID_INPUT", "Enter a valid email address.")
  return email
}

function normalizePhone(value: string) {
  try {
    return normalizeAuthPhone(value)
  } catch (error) {
    throw new ShoppingError(
      "INVALID_INPUT",
      error instanceof Error ? error.message : "Enter a valid phone number.",
    )
  }
}

/** A Shopping joiner whose chosen identifier is still free to set. */
async function requireSecurableShopper(
  tx: DbClient,
  userId: string,
  channel: SecureChannel,
) {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, phone: true },
  })
  if (!user || !(await isShoppingParticipant(tx, user)))
    throw new ShoppingError(
      "NOT_A_GUEST",
      "Only a shopper who joined with a code can secure access here.",
    )
  if (channel === "email" && !PLACEHOLDER_EMAIL.test(user.email))
    throw new ShoppingError(
      "INVALID_INPUT",
      "This account already has an email address.",
    )
  if (channel === "phone" && user.phone)
    throw new ShoppingError(
      "INVALID_INPUT",
      "This account already has a phone number.",
    )
  return user
}

async function assertAddressFree(
  tx: DbClient,
  channel: SecureChannel,
  address: string,
  userId: string,
) {
  const other = await tx.user.findFirst({
    where: {
      id: { not: userId },
      ...(channel === "email" ? { email: address } : { phone: address }),
    },
    select: { id: true },
  })
  if (other)
    throw new ShoppingError(
      "ACCOUNT_EXISTS",
      channel === "email"
        ? "This email already has an EwaTrade account. Sign in with it to keep your trips."
        : "This number already has an EwaTrade account. Sign in with it to keep your trips.",
    )
}

/**
 * Starts securing a guest with an email or WhatsApp number. The API sends the
 * returned code (email or WhatsApp). An address that already belongs to an
 * account is refused with ACCOUNT_EXISTS: sign in to it, then attach.
 */
export async function startShoppingSecureChallenge(
  db: PrismaClient,
  input: {
    userId: string
    channel: SecureChannel
    address: string
    network: string
  },
  now = new Date(),
) {
  const address =
    input.channel === "email"
      ? normalizeEmail(input.address)
      : normalizePhone(input.address)
  if (!input.network.trim())
    throw new ShoppingError(
      "TOO_MANY_REQUESTS",
      "Verification is temporarily unavailable.",
    )
  const fixed =
    input.channel === "phone"
      ? isLocalPhoneAuth()
      : shouldUseFixedMobileOwnerOtp(process.env)
  const code = fixed
    ? "123456"
    : randomInt(0, 1_000_000).toString().padStart(6, "0")
  const expiresAt = new Date(now.getTime() + 10 * 60_000)
  return db.$transaction(
    async (tx) => {
      await requireSecurableShopper(tx, input.userId, input.channel)
      await assertAddressFree(tx, input.channel, address, input.userId)
      const identifier = challengeIdentifier(
        input.channel,
        input.userId,
        address,
      )
      try {
        await consumePhoneOtpSendBudget(
          tx,
          `shopping-secure:network:${input.network}`,
          20,
          now,
        )
        await consumePhoneOtpSendBudget(
          tx,
          `shopping-secure:user:${input.userId}`,
          5,
          now,
        )
        await consumePhoneOtpSendBudget(
          tx,
          `shopping-secure:address:${address}`,
          5,
          now,
        )
      } catch {
        throw new ShoppingError(
          "TOO_MANY_REQUESTS",
          "Too many codes requested. Try again later.",
        )
      }
      const previous = await tx.verification.findFirst({
        where: { identifier },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      })
      if (previous && now.getTime() - previous.createdAt.getTime() < 60_000)
        throw new ShoppingError(
          "TOO_MANY_REQUESTS",
          "Wait one minute before requesting another code.",
        )
      const value = JSON.stringify({
        attempts: 0,
        codeHash: phoneAuthDigest(`${identifier}:${code}`),
      })
      await tx.verification.deleteMany({ where: { identifier } })
      await tx.verification.create({ data: { identifier, value, expiresAt } })
      return {
        channel: input.channel,
        address,
        code,
        expiresAt,
        identifier,
        value,
      }
    },
    { ...TRANSACTION },
  )
}

/** Drops a challenge whose code could not be delivered. */
export async function discardShoppingSecureChallenge(
  db: PrismaClient,
  issued: { identifier: string; value: string },
) {
  await db.verification.deleteMany({
    where: { identifier: issued.identifier, value: issued.value },
  })
}

/**
 * Completes securing: the guest account now owns the verified email (and an
 * optional password, already hashed by the auth layer) or WhatsApp number, so
 * a normal sign-in on another phone finds the same account and trips.
 */
export async function completeShoppingSecureChallenge(
  db: PrismaClient,
  input: {
    userId: string
    channel: SecureChannel
    address: string
    code: string
    passwordHash?: string | null
  },
  now = new Date(),
) {
  const address =
    input.channel === "email"
      ? normalizeEmail(input.address)
      : normalizePhone(input.address)
  const result = await db.$transaction<
    { error: string } | { secured: true; channel: SecureChannel }
  >(
    async (tx) => {
      await requireSecurableShopper(tx, input.userId, input.channel)
      const identifier = challengeIdentifier(
        input.channel,
        input.userId,
        address,
      )
      const row = await tx.verification.findFirst({
        where: { identifier },
        orderBy: { createdAt: "desc" },
      })
      if (!row || row.expiresAt.getTime() <= now.getTime())
        return { error: "The code expired. Request a new code." }
      let challenge: { attempts: number; codeHash: string }
      try {
        challenge = JSON.parse(row.value)
      } catch {
        return { error: "Request a new verification code." }
      }
      if (
        !Number.isInteger(challenge?.attempts) ||
        challenge.attempts < 0 ||
        !/^[a-f0-9]{64}$/.test(challenge.codeHash ?? "")
      )
        return { error: "Request a new verification code." }
      if (challenge.attempts >= 5)
        return { error: "Too many incorrect codes. Request a new code." }
      const actual = Buffer.from(
        phoneAuthDigest(`${identifier}:${input.code}`),
        "hex",
      )
      if (
        !/^\d{6}$/.test(input.code) ||
        !timingSafeEqual(Buffer.from(challenge.codeHash, "hex"), actual)
      ) {
        await tx.verification.update({
          where: { id: row.id },
          data: {
            value: JSON.stringify({
              ...challenge,
              attempts: challenge.attempts + 1,
            }),
          },
        })
        return { error: "The verification code is incorrect." }
      }
      await assertAddressFree(tx, input.channel, address, input.userId)
      await tx.user.update({
        where: { id: input.userId },
        data:
          input.channel === "email"
            ? { email: address, emailVerified: true, emailVerifiedAt: now }
            : { phone: address, phoneVerifiedAt: now },
      })
      if (input.channel === "email" && input.passwordHash) {
        const credential = await tx.account.findFirst({
          where: { userId: input.userId, providerId: "credential" },
          select: { id: true },
        })
        if (credential)
          await tx.account.update({
            where: { id: credential.id },
            data: { password: input.passwordHash },
          })
        else
          await tx.account.create({
            data: {
              userId: input.userId,
              accountId: input.userId,
              providerId: "credential",
              password: input.passwordHash,
            },
          })
      }
      await tx.shoppingCodeJoin.updateMany({
        where: { userId: input.userId, removedAt: null, guest: true },
        data: { guest: false, securedAt: now },
      })
      const consumed = await tx.verification.deleteMany({
        where: { id: row.id },
      })
      if (consumed.count !== 1)
        return { error: "This code has already been used." }
      return { secured: true as const, channel: input.channel }
    },
    { ...TRANSACTION },
  )
  // Wrong guesses must commit; throwing inside would roll the counter back.
  if ("error" in result)
    throw new ShoppingError("VERIFICATION_FAILED", result.error)
  return result
}

/** What the "Keep access on any phone" prompt needs to know. */
export async function getShoppingSecureStatus(db: DbClient, userId: string) {
  const [user, joins, credential, social] = await Promise.all([
    db.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        emailVerified: true,
        phone: true,
        phoneVerifiedAt: true,
      },
    }),
    db.shoppingCodeJoin.findMany({
      where: { userId, removedAt: null },
      select: { guest: true },
    }),
    db.account.findFirst({
      where: { userId, providerId: "credential", password: { not: null } },
      select: { id: true },
    }),
    db.account.findMany({
      where: { userId, providerId: { in: ["google", "apple"] } },
      select: { providerId: true },
    }),
  ])
  if (!user) throw new ShoppingError("NOT_FOUND", "Account not found.")
  const email =
    user.emailVerified && !PLACEHOLDER_EMAIL.test(user.email)
      ? user.email
      : null
  const phone = user.phoneVerifiedAt ? user.phone : null
  return {
    guest:
      joins.some((join) => join.guest) ||
      (isShoppingGuestEmail(user.email) && !user.phoneVerifiedAt),
    secured: Boolean(email || phone),
    email,
    phone,
    hasPassword: Boolean(credential),
    providers: [...new Set(social.map((account) => account.providerId))],
  }
}

export type ShoppingSecureProvider = "google" | "apple"

/**
 * Secure a code-joined shopper in place with Google or Apple: the verified
 * provider identity is linked to this same user (so a later Google/Apple
 * sign-in on any phone opens it), and the provider's verified email replaces
 * the guest placeholder. Never creates a second account; an identity or email
 * that already belongs to another account → ACCOUNT_EXISTS (sign in with it,
 * then attach). Replays with the same identity are no-ops.
 */
export async function secureShoppingGuestWithProvider(
  db: PrismaClient,
  input: {
    userId: string
    provider: ShoppingSecureProvider
    /** The provider's stable subject (`sub`), already verified by the API. */
    providerAccountId: string
    /** Verified email from the provider; Apple may withhold it on repeat consent. */
    email?: string | null
    idToken?: string | null
    /** Apple only: encrypted refresh token and client id, as Apple sign-in stores them. */
    encryptedRefreshToken?: string | null
    clientId?: string | null
  },
  now = new Date(),
) {
  const providerAccountId = input.providerAccountId.trim()
  if (!providerAccountId)
    throw new ShoppingError(
      "VERIFICATION_FAILED",
      "The sign-in provider did not return an account id.",
    )
  const label = input.provider === "google" ? "Google" : "Apple"
  return db.$transaction(
    async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: input.userId },
        select: { id: true, email: true },
      })
      if (!user || !(await isShoppingParticipant(tx, user)))
        throw new ShoppingError(
          "NOT_A_GUEST",
          "Only a shopper who joined with a code can secure access here.",
        )
      const linked = await tx.account.findUnique({
        where: {
          provider_providerAccountId: {
            provider: input.provider,
            providerAccountId,
          },
        },
        select: { userId: true },
      })
      if (linked && linked.userId !== input.userId)
        throw new ShoppingError(
          "ACCOUNT_EXISTS",
          `This ${label} account already has an EwaTrade account. Sign in with ${label} to keep your trips.`,
        )
      const placeholder = PLACEHOLDER_EMAIL.test(user.email)
      const email = input.email ? normalizeEmail(input.email) : null
      if (placeholder && !linked) {
        if (!email)
          throw new ShoppingError(
            "INVALID_INPUT",
            `${label} did not share an email address. Use email or WhatsApp instead.`,
          )
        await assertAddressFree(tx, "email", email, input.userId)
        await tx.user.update({
          where: { id: input.userId },
          data: { email, emailVerified: true, emailVerifiedAt: now },
        })
      }
      const appleTokens =
        input.provider === "apple" && input.encryptedRefreshToken
          ? {
              refreshToken: input.encryptedRefreshToken,
              scope: input.clientId ?? null,
            }
          : {}
      await tx.account.upsert({
        where: {
          provider_providerAccountId: {
            provider: input.provider,
            providerAccountId,
          },
        },
        create: {
          userId: input.userId,
          accountId: providerAccountId,
          providerId: input.provider,
          provider: input.provider,
          providerAccountId,
          idToken: input.idToken ?? null,
          ...appleTokens,
        },
        update: { idToken: input.idToken ?? undefined, ...appleTokens },
      })
      await tx.shoppingCodeJoin.updateMany({
        where: { userId: input.userId, removedAt: null, guest: true },
        data: { guest: false, securedAt: now },
      })
      return {
        secured: true as const,
        provider: input.provider,
        alreadyLinked: Boolean(linked),
      }
    },
    { ...TRANSACTION },
  )
}
