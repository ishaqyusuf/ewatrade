import { createHash } from "node:crypto"

import {
  DomainIntentSource,
  DomainIntentStatus,
  DomainPaymentStatus,
  type Prisma,
} from "../../generated/prisma/client"
import type { DbClient } from "./types"

export { DomainIntentSource, DomainIntentStatus }

/** An unclaimed token is usable for this long after search. */
export const DOMAIN_INTENT_UNCLAIMED_TTL_MS = 30 * 24 * 60 * 60_000
/** Re-check cadence for intents saved while the search service was offline. */
export const DOMAIN_INTENT_RECHECK_BACKOFF_MS = [
  15 * 60_000,
  60 * 60_000,
  6 * 60 * 60_000,
  24 * 60 * 60_000,
] as const
/** After this many failed re-checks the intent waits for checkout instead. */
export const DOMAIN_INTENT_MAX_RECHECK_ATTEMPTS = 8

/** Intents a business still acts on (shown on the payment page). */
export const OPEN_DOMAIN_INTENT_STATUSES = [
  DomainIntentStatus.UNCHECKED,
  DomainIntentStatus.AVAILABLE,
  DomainIntentStatus.TAKEN,
  DomainIntentStatus.AWAITING_PAYMENT,
] as const

export class DomainIntentError extends Error {
  constructor(
    readonly code:
      | "NOT_FOUND"
      | "ALREADY_CLAIMED"
      | "EXPIRED"
      | "ALREADY_BOUND"
      | "CLOSED",
    message: string,
  ) {
    super(message)
    this.name = "DomainIntentError"
  }
}

export function hashDomainIntentToken(token: string) {
  return createHash("sha256").update(token.trim()).digest("hex")
}

export function nextDomainIntentRecheckAt(attempts: number, now = new Date()) {
  const index = Math.min(
    Math.max(attempts, 0),
    DOMAIN_INTENT_RECHECK_BACKOFF_MS.length - 1,
  )
  return new Date(
    now.getTime() + (DOMAIN_INTENT_RECHECK_BACKOFF_MS[index] ?? 0),
  )
}

const intentSelect = {
  boundAt: true,
  cancelledAt: true,
  checkoutAttempt: true,
  claimedAt: true,
  claimedByUserId: true,
  createdAt: true,
  domainOrderId: true,
  expiresAt: true,
  id: true,
  isPremium: true,
  lastCheckedAt: true,
  normalizedDomain: true,
  paidAt: true,
  payLaterAt: true,
  source: true,
  status: true,
  storeId: true,
  tenantId: true,
  tld: true,
  updatedAt: true,
  domainOrder: {
    select: {
      amountMinor: true,
      checkoutUrl: true,
      createdAt: true,
      currencyCode: true,
      id: true,
      paymentReference: true,
      paymentStatus: true,
      registrationStatus: true,
    },
  },
} satisfies Prisma.DomainIntentSelect

export type DomainIntentRecord = Prisma.DomainIntentGetPayload<{
  select: typeof intentSelect
}>

export async function createDomainIntent(
  db: DbClient,
  input: {
    checkedAt: Date | null
    isPremium: boolean
    normalizedDomain: string
    now?: Date
    source: DomainIntentSource
    status: "UNCHECKED" | "AVAILABLE" | "TAKEN"
    tld: string
    tokenHash: string
  },
) {
  const now = input.now ?? new Date()
  return db.domainIntent.create({
    data: {
      expiresAt: new Date(now.getTime() + DOMAIN_INTENT_UNCLAIMED_TTL_MS),
      isPremium: input.isPremium,
      lastCheckedAt: input.checkedAt,
      nextCheckAt:
        input.status === DomainIntentStatus.UNCHECKED
          ? nextDomainIntentRecheckAt(0, now)
          : null,
      normalizedDomain: input.normalizedDomain,
      source: input.source,
      status: input.status,
      tld: input.tld,
      tokenHash: input.tokenHash,
    },
    select: intentSelect,
  })
}

/**
 * Claims an unclaimed, unexpired token for one user. The conditional update
 * makes a token claimable exactly once; the same user claiming again is a
 * harmless retry, anyone else is refused.
 */
export async function claimDomainIntent(
  db: DbClient,
  input: { now?: Date; tokenHash: string; userId: string },
) {
  const now = input.now ?? new Date()
  const claimed = await db.domainIntent.updateMany({
    data: { claimedAt: now, claimedByUserId: input.userId },
    where: {
      claimedByUserId: null,
      expiresAt: { gt: now },
      status: { not: DomainIntentStatus.CANCELLED },
      tokenHash: input.tokenHash,
    },
  })
  const intent = await db.domainIntent.findUnique({
    select: intentSelect,
    where: { tokenHash: input.tokenHash },
  })

  if (!intent) {
    throw new DomainIntentError("NOT_FOUND", "This domain link is not valid.")
  }
  if (claimed.count === 1 || intent.claimedByUserId === input.userId) {
    return intent
  }
  if (intent.claimedByUserId) {
    throw new DomainIntentError(
      "ALREADY_CLAIMED",
      "This domain link was already used by another account.",
    )
  }
  if (intent.status === DomainIntentStatus.CANCELLED) {
    throw new DomainIntentError("CLOSED", "This domain request was cancelled.")
  }
  throw new DomainIntentError(
    "EXPIRED",
    "This domain link has expired. Search again.",
  )
}

/**
 * Binds a claimed intent to the claimer's business and store. A bound intent
 * belongs to that tenant for good; re-binding to the same tenant is a retry.
 */
export async function bindDomainIntent(
  db: DbClient,
  input: {
    intentId: string
    now?: Date
    storeId: string
    tenantId: string
    userId: string
  },
) {
  const store = await db.store.findFirst({
    select: { id: true },
    where: { id: input.storeId, tenantId: input.tenantId },
  })
  if (!store) {
    throw new DomainIntentError("NOT_FOUND", "Store not found.")
  }
  const bound = await db.domainIntent.updateMany({
    data: {
      boundAt: input.now ?? new Date(),
      storeId: input.storeId,
      tenantId: input.tenantId,
    },
    where: {
      claimedByUserId: input.userId,
      id: input.intentId,
      status: { in: [...OPEN_DOMAIN_INTENT_STATUSES] },
      tenantId: null,
    },
  })
  const intent = await db.domainIntent.findFirst({
    select: intentSelect,
    where: { claimedByUserId: input.userId, id: input.intentId },
  })
  if (!intent) {
    throw new DomainIntentError("NOT_FOUND", "Domain request not found.")
  }
  if (bound.count === 1 || intent.tenantId === input.tenantId) return intent
  if (intent.tenantId) {
    throw new DomainIntentError(
      "ALREADY_BOUND",
      "This domain request belongs to another business.",
    )
  }
  throw new DomainIntentError("CLOSED", "This domain request is closed.")
}

/**
 * Signup hook: when a new business and its first store are created, the
 * newest intent the owner claimed but has not bound yet moves onto it.
 * Returns null when there is nothing to bind (the common case).
 */
export async function bindClaimedDomainIntentForNewStore(
  db: DbClient,
  input: { now?: Date; storeId: string; tenantId: string; userId: string },
) {
  const pending = await db.domainIntent.findFirst({
    orderBy: { claimedAt: "desc" },
    select: { id: true },
    where: {
      claimedByUserId: input.userId,
      status: { in: [...OPEN_DOMAIN_INTENT_STATUSES] },
      tenantId: null,
    },
  })
  if (!pending) return null
  return bindDomainIntent(db, { ...input, intentId: pending.id }).catch(
    (error: unknown) => {
      // Lost a race with another bind; signup must not fail over it.
      if (error instanceof DomainIntentError) return null
      throw error
    },
  )
}

/** Signup hook for routes that already hold the token (onboarding signup). */
export async function claimAndBindDomainIntentForNewStore(
  db: DbClient,
  input: { storeId: string; tenantId: string; token: string; userId: string },
) {
  try {
    const intent = await claimDomainIntent(db, {
      tokenHash: hashDomainIntentToken(input.token),
      userId: input.userId,
    })
    return await bindDomainIntent(db, { ...input, intentId: intent.id })
  } catch (error) {
    // A bad or reused token never blocks account creation.
    if (error instanceof DomainIntentError) return null
    throw error
  }
}

/** The intent a user claimed but has not bound to a business yet. */
export async function getUnboundDomainIntentForUser(
  db: DbClient,
  input: { userId: string },
) {
  return db.domainIntent.findFirst({
    orderBy: { claimedAt: "desc" },
    select: intentSelect,
    where: {
      claimedByUserId: input.userId,
      status: { in: [...OPEN_DOMAIN_INTENT_STATUSES] },
      tenantId: null,
    },
  })
}

/** Tenant-scoped read; never returns another tenant's intent. */
export async function getDomainIntentForTenant(
  db: DbClient,
  input: { intentId?: string | null; tenantId: string },
) {
  return db.domainIntent.findFirst({
    orderBy: { createdAt: "desc" },
    select: intentSelect,
    where: input.intentId
      ? { id: input.intentId, tenantId: input.tenantId }
      : {
          status: {
            in: [...OPEN_DOMAIN_INTENT_STATUSES, DomainIntentStatus.PAID],
          },
          tenantId: input.tenantId,
        },
  })
}

export async function recordDomainIntentCheck(
  db: DbClient,
  input: {
    checkedAt: Date
    intentId: string
    isPremium: boolean
    status: "AVAILABLE" | "TAKEN"
  },
) {
  const updated = await db.domainIntent.updateMany({
    data: {
      isPremium: input.isPremium,
      lastCheckedAt: input.checkedAt,
      nextCheckAt: null,
      status: input.status,
    },
    where: {
      id: input.intentId,
      // Never move an intent backwards from checkout, payment or cancel.
      status: {
        in: [
          DomainIntentStatus.UNCHECKED,
          DomainIntentStatus.AVAILABLE,
          DomainIntentStatus.TAKEN,
        ],
      },
    },
  })
  return updated.count === 1
}

export async function deferDomainIntentRecheck(
  db: DbClient,
  input: { attempts: number; intentId: string; now?: Date },
) {
  return db.domainIntent.updateMany({
    data: {
      checkAttempts: input.attempts,
      nextCheckAt:
        input.attempts >= DOMAIN_INTENT_MAX_RECHECK_ATTEMPTS
          ? null
          : nextDomainIntentRecheckAt(input.attempts, input.now),
    },
    where: { id: input.intentId, status: DomainIntentStatus.UNCHECKED },
  })
}

/** Reserves the next checkout attempt number (compare-and-set). */
export async function reserveDomainIntentCheckoutAttempt(
  db: DbClient,
  input: { expectedAttempt: number; intentId: string; tenantId: string },
) {
  const updated = await db.domainIntent.updateMany({
    data: { checkoutAttempt: input.expectedAttempt + 1 },
    where: {
      checkoutAttempt: input.expectedAttempt,
      id: input.intentId,
      tenantId: input.tenantId,
    },
  })
  return updated.count === 1
}

export async function linkDomainIntentOrder(
  db: DbClient,
  input: { domainOrderId: string; intentId: string; tenantId: string },
) {
  await db.domainIntent.updateMany({
    data: {
      domainOrderId: input.domainOrderId,
      payLaterAt: null,
      status: DomainIntentStatus.AWAITING_PAYMENT,
    },
    where: {
      id: input.intentId,
      status: { in: [...OPEN_DOMAIN_INTENT_STATUSES] },
      tenantId: input.tenantId,
    },
  })
  return getDomainIntentForTenant(db, {
    intentId: input.intentId,
    tenantId: input.tenantId,
  })
}

export async function closeDomainIntent(
  db: DbClient,
  input: {
    action: "cancel" | "pay_later"
    intentId: string
    now?: Date
    tenantId: string
  },
) {
  const now = input.now ?? new Date()
  await db.domainIntent.updateMany({
    data:
      input.action === "cancel"
        ? { cancelledAt: now, status: DomainIntentStatus.CANCELLED }
        : { payLaterAt: now },
    where: {
      id: input.intentId,
      status: { in: [...OPEN_DOMAIN_INTENT_STATUSES] },
      tenantId: input.tenantId,
    },
  })
  const intent = await getDomainIntentForTenant(db, input)
  if (!intent) {
    throw new DomainIntentError("NOT_FOUND", "Domain request not found.")
  }
  return intent
}

/**
 * Inside markDomainOrderPaid's transaction: the intent this order paid for
 * becomes PAID. Falls back to the tenant's open intent for the same name so a
 * checkout link from an earlier attempt still settles the intent.
 */
export async function settleDomainIntentForPaidOrder(
  tx: DbClient,
  order: { id: string; normalizedDomain: string; tenantId: string },
  now = new Date(),
) {
  const intent =
    (await tx.domainIntent.findUnique({
      select: { id: true, status: true },
      where: { domainOrderId: order.id },
    })) ??
    (await tx.domainIntent.findFirst({
      orderBy: { createdAt: "desc" },
      select: { id: true, status: true },
      where: {
        normalizedDomain: order.normalizedDomain,
        status: { in: [...OPEN_DOMAIN_INTENT_STATUSES] },
        tenantId: order.tenantId,
      },
    }))
  if (!intent || intent.status === DomainIntentStatus.PAID) return null
  return tx.domainIntent.update({
    data: {
      domainOrderId: order.id,
      paidAt: now,
      status: DomainIntentStatus.PAID,
    },
    select: { id: true },
    where: { id: intent.id },
  })
}

/** Bounded batch of bound, unchecked intents due for a re-check. */
export async function listDomainIntentsDueForRecheck(
  db: DbClient,
  input: { limit: number; now?: Date },
) {
  return db.domainIntent.findMany({
    orderBy: { nextCheckAt: "asc" },
    select: {
      checkAttempts: true,
      claimedBy: {
        select: { email: true, firstName: true, phone: true },
      },
      id: true,
      normalizedDomain: true,
      tenant: { select: { name: true } },
      tenantId: true,
    },
    take: Math.min(Math.max(input.limit, 1), 100),
    where: {
      nextCheckAt: { lte: input.now ?? new Date() },
      status: DomainIntentStatus.UNCHECKED,
      tenantId: { not: null },
    },
  })
}

export async function hasDomainIntentsDueForRecheck(
  db: DbClient,
  now = new Date(),
) {
  const due = await db.domainIntent.findFirst({
    select: { id: true },
    where: {
      nextCheckAt: { lte: now },
      status: DomainIntentStatus.UNCHECKED,
      tenantId: { not: null },
    },
  })
  return Boolean(due)
}

/** Claims the one owner notice for a re-checked intent (send at most once). */
export async function claimDomainIntentOwnerNotice(
  db: DbClient,
  input: { intentId: string; now?: Date },
) {
  const updated = await db.domainIntent.updateMany({
    data: { ownerNotifiedAt: input.now ?? new Date() },
    where: { id: input.intentId, ownerNotifiedAt: null },
  })
  return updated.count === 1
}

export function isDomainOrderSettled(paymentStatus: DomainPaymentStatus) {
  return (
    paymentStatus === DomainPaymentStatus.PAID ||
    paymentStatus === DomainPaymentStatus.REFUND_PENDING ||
    paymentStatus === DomainPaymentStatus.REFUNDED
  )
}

/**
 * Public per-network budget on the shared atomic rate bucket table (same
 * facility as the store-link check). Returns false once over the limit.
 */
export async function consumeDomainPublicBudget(
  db: DbClient,
  input: {
    limitPerMinute: number
    network: string | null
    now?: Date
    scope: "domain-search" | "domain-intent"
  },
) {
  const now = input.now ?? new Date()
  const bucketDigest = createHash("sha256")
    .update(
      `${input.scope}:${input.network ?? "unknown"}:${Math.floor(now.getTime() / 60_000)}`,
    )
    .digest("hex")
  const bucket = await db.accountPrivacyRateBucket.upsert({
    create: { bucketDigest, sentCount: 1, windowStartedAt: now },
    select: { sentCount: true },
    update: { sentCount: { increment: 1 } },
    where: { bucketDigest },
  })
  return bucket.sentCount <= input.limitPerMinute
}
