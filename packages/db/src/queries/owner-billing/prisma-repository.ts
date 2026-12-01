import { Prisma, type PrismaClient } from "../../../generated/prisma/client"
import type { RetailOpsPaidPlanId } from "../retail-ops-subscription-plans"
import type { DbClient } from "../types"
import {
  type OwnerBillingRepository,
  type OwnerBillingTransaction,
  enrollOwnerBusiness,
} from "./commands"
import {
  type OwnerBillingAccount,
  type OwnerBillingEnvironment,
  OwnerBillingPolicyError,
  type OwnerBillingProvider,
  type OwnerBillingSubscription,
  type OwnerBusinessCoverage,
  currentOwnerSubscription,
  ownerSubscriptionPurchaseSlot,
  projectOwnerBusinessAccess,
} from "./policy"
import {
  type AppStoreReviewConfig,
  resolveOwnerBillingEnvironment,
} from "./review-environment"
import { findPendingOwnerWebCheckout } from "./web-checkout-journal"

/**
 * Owner-wide billing stays off until the reviewed cutover. Both the explicit
 * switch and a valid store environment are required; anything else is "off".
 */
export function ownerBillingRuntime(
  env: Record<string, string | undefined> = process.env,
): { environment: OwnerBillingEnvironment } | null {
  const environment = env.STORE_BILLING_ENVIRONMENT
  if (env.OWNER_BILLING_ENABLED !== "true") return null
  if (environment !== "production" && environment !== "sandbox") return null
  return { environment }
}

// Every owner billing transaction locks in this order: account, then Tenant.
// ReadCommitted is deliberate: each read after the locks sees committed state,
// where a Serializable snapshot taken before a lock wait would be stale.
const OWNER_BILLING_TRANSACTION_OPTIONS = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 10_000,
  timeout: 30_000,
} as const

export async function lockOwnerBillingAccount(
  tx: Pick<DbClient, "$executeRaw">,
  accountId: string,
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`owner-billing-account:${accountId}`}, 0))`
}

async function lockOwnerBillingTenant(
  tx: Prisma.TransactionClient,
  tenantId: string,
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`owner-billing-tenant:${tenantId}`}, 0))`
}

export function runOwnerBillingTransaction<T>(
  db: PrismaClient,
  accountId: string,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return db.$transaction(
    async (tx) => {
      await lockOwnerBillingAccount(tx, accountId)
      return work(tx)
    },
    { ...OWNER_BILLING_TRANSACTION_OPTIONS },
  )
}

function toOwnerPaidPlanId(planId: string): RetailOpsPaidPlanId {
  if (planId === "starter" || planId === "growth" || planId === "pro")
    return planId
  throw new OwnerBillingPolicyError("INVALID_STATE")
}

function toOwnerSubscriptionStatus(
  status: string,
): OwnerBillingSubscription["status"] {
  if (status === "ACTIVE" || status === "SUSPENDED" || status === "CANCELLED")
    return status
  throw new OwnerBillingPolicyError("INVALID_STATE")
}

export function toOwnerBillingProvider(provider: string): OwnerBillingProvider {
  if (provider === "APP_STORE") return "app_store"
  if (provider === "PLAY_STORE") return "play_store"
  if (provider === "OTHER") return "paystack"
  throw new OwnerBillingPolicyError("INVALID_STATE")
}

export function toDurableBillingProvider(provider: OwnerBillingProvider) {
  return provider === "app_store"
    ? ("APP_STORE" as const)
    : provider === "play_store"
      ? ("PLAY_STORE" as const)
      : ("OTHER" as const)
}

function toOwnerEnvironment(environment: string): OwnerBillingEnvironment {
  if (environment === "production" || environment === "sandbox")
    return environment
  throw new OwnerBillingPolicyError("INVALID_STATE")
}

export function mapOwnerBillingSubscription(row: {
  accountId: string
  provider: string
  environment: string
  purchaseDigest: string
  planId: string
  status: string
  currentPeriodEndsAt: Date
  cancelAtPeriodEnd?: boolean
}): OwnerBillingSubscription {
  return {
    accountId: row.accountId,
    provider: toOwnerBillingProvider(row.provider),
    environment: toOwnerEnvironment(row.environment),
    purchaseDigest: row.purchaseDigest,
    planId: toOwnerPaidPlanId(row.planId),
    status: toOwnerSubscriptionStatus(row.status),
    currentPeriodEndsAt: row.currentPeriodEndsAt,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd === true,
  }
}

const subscriptionSelect = {
  accountId: true,
  provider: true,
  environment: true,
  purchaseDigest: true,
  planId: true,
  status: true,
  currentPeriodEndsAt: true,
  cancelAtPeriodEnd: true,
} satisfies Prisma.OwnerBillingSubscriptionSelect

async function readAccount(
  db: DbClient,
  accountId: string,
  lockOwner: boolean,
): Promise<OwnerBillingAccount | null> {
  const account = await db.ownerBillingAccount.findUnique({
    where: { id: accountId },
    select: { id: true, ownerUserId: true },
  })
  if (!account) return null
  // The owner row is shared-locked so a concurrent account removal waits.
  const owner = lockOwner
    ? await db.$queryRaw<
        { id: string }[]
      >`SELECT "id" FROM "User" WHERE "id" = ${account.ownerUserId} FOR SHARE`
    : await db.user.findMany({
        where: { id: account.ownerUserId },
        select: { id: true },
      })
  return {
    id: account.id,
    ownerUserId: account.ownerUserId,
    ownerIsActive: owner.length === 1,
  }
}

async function readSubscription(db: DbClient, accountId: string) {
  const row = await db.ownerBillingSubscription.findUnique({
    where: { accountId },
    select: subscriptionSelect,
  })
  return row ? mapOwnerBillingSubscription(row) : null
}

async function readCoverage(db: DbClient, accountId: string) {
  const rows = await db.ownerBusinessCoverage.findMany({
    where: { accountId, activeTenantId: { not: null } },
    select: { accountId: true, tenantId: true, enrolledAt: true },
  })
  return rows satisfies OwnerBusinessCoverage[]
}

async function readOwnedTenantIds(
  db: DbClient,
  ownerUserId: string,
  tenantIds: string[],
  lock: boolean,
) {
  if (tenantIds.length === 0) return []
  if (!lock) {
    const rows = await db.membership.findMany({
      where: {
        userId: ownerUserId,
        tenantId: { in: tenantIds },
        role: "OWNER",
        status: "ACTIVE",
        tenant: { isActive: true },
      },
      select: { tenantId: true },
    })
    return rows.map((row) => row.tenantId)
  }
  // Shared row locks make a concurrent membership or Tenant change wait until
  // this coverage decision commits, and make this read wait for theirs.
  const rows = await db.$queryRaw<{ tenantId: string }[]>`
    SELECT m."tenantId"
    FROM "Membership" m
    JOIN "Tenant" t ON t."id" = m."tenantId"
    WHERE m."userId" = ${ownerUserId}
      AND m."tenantId" = ANY(${tenantIds}::text[])
      AND m."role" = 'OWNER'
      AND m."status" = 'ACTIVE'
      AND t."isActive" = true
    ORDER BY m."tenantId"
    FOR SHARE OF m, t`
  return rows.map((row) => row.tenantId)
}

function createTransactionPort(
  tx: Prisma.TransactionClient,
  now: () => Date,
): OwnerBillingTransaction {
  const ownerOf = async (accountId: string) => {
    const account = await tx.ownerBillingAccount.findUnique({
      where: { id: accountId },
      select: { ownerUserId: true },
    })
    if (!account) throw new OwnerBillingPolicyError("OWNER_REQUIRED")
    return account.ownerUserId
  }
  return {
    getAccount: (accountId) => readAccount(tx, accountId, true),
    getSubscription: (accountId) => readSubscription(tx, accountId),
    listCoverage: (accountId) => readCoverage(tx, accountId),
    async getCoverage(tenantId) {
      return tx.ownerBusinessCoverage.findUnique({
        where: { activeTenantId: tenantId },
        select: { accountId: true, tenantId: true, enrolledAt: true },
      })
    },
    getOwnedTenantIds: (ownerUserId, tenantIds) =>
      readOwnedTenantIds(tx, ownerUserId, tenantIds, true),
    async enrollCoverage(coverage) {
      // Commands only enroll for the account owner, after assertBillingOwner.
      await tx.ownerBusinessCoverage.create({
        data: {
          accountId: coverage.accountId,
          tenantId: coverage.tenantId,
          activeTenantId: coverage.tenantId,
          enrolledAt: coverage.enrolledAt,
          enrolledByUserId: await ownerOf(coverage.accountId),
        },
      })
    },
    async removeCoverage(accountId, tenantId) {
      const released = await tx.ownerBusinessCoverage.updateMany({
        where: { accountId, activeTenantId: tenantId },
        data: {
          activeTenantId: null,
          releasedAt: now(),
          releasedByUserId: await ownerOf(accountId),
        },
      })
      if (released.count !== 1)
        throw new OwnerBillingPolicyError("COVERAGE_CONFLICT")
    },
  }
}

/** Durable port for enrollOwnerBusiness/removeOwnerBusiness; see commands.ts. */
export function createPrismaOwnerBillingRepository(
  db: PrismaClient,
  options: { now?: () => Date } = {},
): OwnerBillingRepository {
  const now = options.now ?? (() => new Date())
  return {
    transaction(scope, work) {
      return db.$transaction(
        async (tx) => {
          await lockOwnerBillingAccount(tx, scope.accountId)
          await lockOwnerBillingTenant(tx, scope.tenantId)
          return work(createTransactionPort(tx, now))
        },
        { ...OWNER_BILLING_TRANSACTION_OPTIONS },
      )
    },
  }
}

/** Creates the account only when its owner is about to be offered a purchase. */
export function getOrCreateOwnerBillingAccount(
  db: DbClient,
  ownerUserId: string,
) {
  return db.ownerBillingAccount.upsert({
    where: { ownerUserId },
    create: { ownerUserId },
    update: {},
    select: { id: true },
  })
}

export function findOwnerBillingAccount(db: DbClient, ownerUserId: string) {
  return db.ownerBillingAccount.findUnique({
    where: { ownerUserId },
    select: { id: true },
  })
}

/** Unlocked read of one account's current facts for catalog/entitlement readers. */
export async function readOwnerCoverageSnapshot(
  db: DbClient,
  input: {
    accountId: string
    tenantIds?: string[]
    environment: OwnerBillingEnvironment
    now?: Date
  },
  reviewConfig?: AppStoreReviewConfig,
) {
  // Nothing here locks: the account, its coverage and its subscription are
  // keyed by the account id and read together, then the owner's user row and
  // memberships together. Same rows and result as reading them one by one.
  const [row, coverage, subscription] = await Promise.all([
    db.ownerBillingAccount.findUnique({
      where: { id: input.accountId },
      select: { id: true, ownerUserId: true },
    }),
    readCoverage(db, input.accountId),
    readSubscription(db, input.accountId),
  ])
  if (!row) return null
  const [owner, ownedTenantIds] = await Promise.all([
    db.user.findMany({
      where: { id: row.ownerUserId },
      select: { id: true },
    }),
    readOwnedTenantIds(
      db,
      row.ownerUserId,
      [
        ...new Set([
          ...coverage.map((entry) => entry.tenantId),
          ...(input.tenantIds ?? []),
        ]),
      ],
      false,
    ),
  ])
  const account: OwnerBillingAccount = {
    id: row.id,
    ownerUserId: row.ownerUserId,
    ownerIsActive: owner.length === 1,
  }
  return {
    account,
    coverage,
    subscription,
    ownedTenantIds,
    environment: resolveOwnerBillingEnvironment(
      input.environment,
      account.ownerUserId,
      subscription?.provider,
      reviewConfig,
    ),
    now: input.now ?? new Date(),
  }
}

/**
 * The plan the owner-wide subscription projects onto one business, or null when
 * the business has no current coverage. A projection only: membership, roles,
 * Store scope and every domain check remain independently required.
 */
export async function getOwnerBusinessAccess(
  db: DbClient,
  input: {
    tenantId: string
    environment: OwnerBillingEnvironment
    now?: Date
  },
) {
  const coverage = await db.ownerBusinessCoverage.findUnique({
    where: { activeTenantId: input.tenantId },
    select: { accountId: true },
  })
  if (!coverage) return null
  const snapshot = await readOwnerCoverageSnapshot(db, {
    accountId: coverage.accountId,
    tenantIds: [input.tenantId],
    environment: input.environment,
    now: input.now,
  })
  if (!snapshot) return null
  return {
    ...projectOwnerBusinessAccess(snapshot, input.tenantId),
    currentPeriodEndsAt: snapshot.subscription?.currentPeriodEndsAt ?? null,
  }
}

/**
 * The active coverage rows of the Tenant with this slug: the same rows as the
 * `activeTenantId` read in getOwnerCoveredPlanIds, keyed by the unique slug so
 * a storefront can start it beside its Site read instead of after it.
 */
export function readOwnerCoverageByTenantSlug(db: DbClient, slug: string) {
  return db.$queryRaw<
    { accountId: string; tenantId: string; activeTenantId: string }[]
  >`
    SELECT c."accountId", c."tenantId", c."activeTenantId"
    FROM "OwnerBusinessCoverage" c
    JOIN "Tenant" t ON t."id" = c."activeTenantId"
    WHERE t."slug" = ${slug}`
}

/**
 * Batched form of getOwnerBusinessAccess for readers that project many
 * businesses or preloaded tenant rows: the plan of each currently covered
 * Tenant, keyed by Tenant id. Uncovered, over-limit and stale rows are absent.
 */
export async function getOwnerCoveredPlanIds(
  db: DbClient,
  input: {
    tenantIds: readonly string[]
    environment: OwnerBillingEnvironment
    now?: Date
    /** Historical access is allowed only for these server-read cohort Tenants. */
    retainedTenantIds?: readonly string[] | Promise<readonly string[]>
    /** This same coverage read, already started by the caller (same filter). */
    coverage?: Promise<readonly { accountId: string; tenantId: string }[]>
  },
) {
  const plans = new Map<string, RetailOpsPaidPlanId>()
  if (!input.tenantIds.length) return plans
  const rows = await (input.coverage ??
    db.ownerBusinessCoverage.findMany({
      where: { activeTenantId: { in: [...new Set(input.tenantIds)] } },
      select: { accountId: true, tenantId: true },
    }))
  if (!rows.length) return plans
  const retainedTenantIds = await input.retainedTenantIds
  const byAccount = new Map<string, string[]>()
  for (const row of rows)
    byAccount.set(row.accountId, [
      ...(byAccount.get(row.accountId) ?? []),
      row.tenantId,
    ])
  for (const [accountId, tenantIds] of byAccount) {
    const snapshot = await readOwnerCoverageSnapshot(db, {
      accountId,
      tenantIds,
      environment: input.environment,
      now: input.now,
    })
    if (!snapshot) continue
    for (const tenantId of tenantIds) {
      const access = projectOwnerBusinessAccess(snapshot, tenantId)
      if (access.reason === "covered" && access.planId !== "free")
        plans.set(tenantId, access.planId)
      else if (retainedTenantIds?.includes(tenantId) && access.retainedPlanId)
        plans.set(tenantId, access.retainedPlanId)
    }
  }
  return plans
}

/** What the purchase screen needs: the owner's current receipt and this business. */
export async function getOwnerBillingCatalogState(
  db: DbClient,
  input: {
    accountId: string
    tenantId: string
    environment: OwnerBillingEnvironment
    now?: Date
  },
) {
  const snapshot = await readOwnerCoverageSnapshot(db, {
    accountId: input.accountId,
    tenantIds: [input.tenantId],
    environment: input.environment,
    now: input.now,
  })
  if (!snapshot) return null
  const current = currentOwnerSubscription(snapshot)
  const occupied = ownerSubscriptionPurchaseSlot(snapshot)
  const purchase =
    occupied?.provider === "play_store"
      ? await db.ownerBillingPurchase.findUnique({
          where: {
            provider_purchaseDigest: {
              provider: "PLAY_STORE",
              purchaseDigest: occupied.purchaseDigest,
            },
          },
          select: { accountId: true, productId: true },
        })
      : null
  const pendingWeb =
    !occupied && process.env.WEB_BILLING_ENVIRONMENT
      ? await findPendingOwnerWebCheckout(db, input.accountId)
      : null
  return {
    hasSubscription: Boolean(current),
    subscriptionProvider: snapshot.subscription?.provider ?? null,
    activeProvider: occupied
      ? toDurableBillingProvider(occupied.provider)
      : pendingWeb
        ? ("OTHER" as const)
        : null,
    enrolled: snapshot.coverage.some(
      (row) =>
        row.accountId === snapshot.account.id &&
        row.tenantId === input.tenantId,
    ),
    activePlayProductId:
      purchase?.accountId === snapshot.account.id ? purchase.productId : null,
    access: projectOwnerBusinessAccess(snapshot, input.tenantId),
  }
}

/**
 * After signup commits, cover the businesses it created while the owner's
 * subscription has free slots. Businesses the owner released earlier are not
 * re-enrolled; a full plan or no subscription simply leaves them uncovered.
 */
export async function enrollOwnerSignupBusinesses(
  db: PrismaClient,
  input: {
    ownerUserId: string
    tenantIds: string[]
    environment: OwnerBillingEnvironment
  },
) {
  const account = await findOwnerBillingAccount(db, input.ownerUserId)
  if (!account) return []
  const repository = createPrismaOwnerBillingRepository(db)
  const enrolled: string[] = []
  for (const tenantId of input.tenantIds) {
    try {
      const result = await enrollOwnerBusiness(
        repository,
        { accountId: account.id, actorUserId: input.ownerUserId, tenantId },
        { environment: input.environment, now: () => new Date() },
      )
      if (result.action === "enroll") enrolled.push(tenantId)
    } catch (error) {
      if (!(error instanceof OwnerBillingPolicyError)) throw error
      if (
        error.code === "BUSINESS_LIMIT_REACHED" ||
        error.code === "SUBSCRIPTION_REQUIRED"
      )
        break
    }
  }
  return enrolled
}
