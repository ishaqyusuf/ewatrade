import { randomUUID } from "node:crypto"
import { qaPolicyTarget } from "@ewatrade/utils/qa-policy-server"
import type { Prisma, PrismaClient } from "../../generated/prisma/client"
import {
  getRetailOpsSubscriptionSnapshot,
  isLapsedQaTestPlan,
  processRetailOpsBillingProviderEvent,
} from "./retail-ops-subscriptions"

/**
 * QA test entitlement: an expiring internal plan grant on one QA business, so
 * testers can reach paid features without a store purchase or a global billing
 * bypass. It is an ordinary MANUAL TenantSubscription with a recognizable id,
 * so billing provenance stays truthful. Removing it, or letting it expire,
 * returns the business to its own plan; grant "free" to test unpaid denials.
 * Development and Preview only.
 */
export const QA_TEST_ENTITLEMENT_PLANS = [
  "free",
  "starter",
  "growth",
  "pro",
] as const
export type QaTestEntitlementPlan = (typeof QA_TEST_ENTITLEMENT_PLANS)[number]

const MIN_DURATION_MS = 60 * 60 * 1000
const MAX_DURATION_MS = 30 * 24 * 60 * 60 * 1000

export class QaTestEntitlementError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "QaTestEntitlementError"
  }
}

export function qaTestSubscriptionId(tenantId: string) {
  return `qa-test:${tenantId}`
}

type Target = {
  id: string
  isActive: boolean
  dataClassification: string
  qaSourceDomain: string | null
  qaPurgeStartedAt: Date | null
  storeSubscriptionPurchases: Array<{ id: string }>
  subscription: {
    billingSubscriptionId: string | null
    provider: string
  } | null
}

export function assertQaTestEntitlementTarget(input: {
  action: "grant" | "revoke"
  env?: Record<string, string | undefined>
  tenant: Target | null
}) {
  if (!qaPolicyTarget(input.env ?? process.env))
    throw new QaTestEntitlementError(
      "QA test plans are available in Development and Preview only.",
    )
  const tenant = input.tenant
  if (
    !tenant ||
    !tenant.isActive ||
    tenant.dataClassification !== "QA" ||
    !tenant.qaSourceDomain ||
    tenant.qaPurgeStartedAt
  )
    throw new QaTestEntitlementError(
      "Only an active QA business can use a test plan.",
    )
  if (tenant.storeSubscriptionPurchases.length)
    throw new QaTestEntitlementError(
      "This QA business has a store purchase; its plan is left as purchased.",
    )
  const subscription = tenant.subscription
  const isTestGrant =
    subscription?.provider === "MANUAL" &&
    subscription.billingSubscriptionId === qaTestSubscriptionId(tenant.id)
  // Never overwrite a real (or another manual) billing record.
  if (subscription && !isTestGrant && subscription.provider !== "NONE")
    throw new QaTestEntitlementError(
      "This QA business has its own billing record; its plan is left unchanged.",
    )
  if (input.action === "revoke" && !isTestGrant)
    throw new QaTestEntitlementError(
      "This QA business has no test plan to remove.",
    )
  return {
    subscriptionId: qaTestSubscriptionId(tenant.id),
    tenantId: tenant.id,
  }
}

export function assertQaTestEntitlementExpiry(
  expiresAt: Date,
  now = new Date(),
) {
  const duration = expiresAt.getTime() - now.getTime()
  if (
    !Number.isFinite(duration) ||
    duration < MIN_DURATION_MS ||
    duration > MAX_DURATION_MS
  )
    throw new QaTestEntitlementError(
      "A QA test plan must expire within 1 hour to 30 days.",
    )
}

async function readTarget(
  db: PrismaClient | Prisma.TransactionClient,
  tenantId: string,
) {
  return db.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      isActive: true,
      dataClassification: true,
      qaSourceDomain: true,
      qaPurgeStartedAt: true,
      storeSubscriptionPurchases: { select: { id: true }, take: 1 },
      subscription: {
        select: {
          billingSubscriptionId: true,
          currentPeriodEndsAt: true,
          provider: true,
          status: true,
        },
      },
    },
  })
}

export async function getQaTestEntitlement(
  db: PrismaClient | Prisma.TransactionClient,
  input: { tenantId: string },
) {
  const [tenant, snapshot] = await Promise.all([
    readTarget(db, input.tenantId),
    getRetailOpsSubscriptionSnapshot(db, input),
  ])
  const row = tenant?.subscription
  const active =
    row?.provider === "MANUAL" &&
    row.billingSubscriptionId === qaTestSubscriptionId(input.tenantId) &&
    !isLapsedQaTestPlan(row)
  return {
    active,
    /** The test plan's own expiry while it is active. */
    expiresAt: active ? (row.currentPeriodEndsAt?.toISOString() ?? null) : null,
    /** The plan the business has now, test plan or its own. */
    planId: snapshot.plan.id,
  }
}

/** Grant or revoke the QA test plan; re-checks the target inside the write. */
export async function setQaTestEntitlement(
  db: PrismaClient,
  input:
    | {
        action: "grant"
        actorUserId: string
        expiresAt: Date
        planId: QaTestEntitlementPlan
        tenantId: string
      }
    | { action: "revoke"; actorUserId: string; tenantId: string },
  env: Record<string, string | undefined> = process.env,
) {
  const now = new Date()
  if (input.action === "grant")
    assertQaTestEntitlementExpiry(input.expiresAt, now)
  return db.$transaction(
    async (tx) => {
      const target = assertQaTestEntitlementTarget({
        action: input.action,
        env,
        tenant: await readTarget(tx, input.tenantId),
      })
      // Removal keeps the event history; the lapsed row is then ignored.
      const planId = input.action === "grant" ? input.planId : "free"
      const result = await processRetailOpsBillingProviderEvent(tx, {
        eventId: `qa-test:${target.tenantId}:${input.action}:${randomUUID()}`,
        metadata: {
          action: input.action,
          actorUserId: input.actorUserId,
          purpose: "qa_test_entitlement",
        },
        provider: "manual",
        subscription: {
          billingSubscriptionId: target.subscriptionId,
          cancelAtPeriodEnd: false,
          cancelledAt: input.action === "revoke" ? now : null,
          currentPeriodEndsAt: input.action === "grant" ? input.expiresAt : now,
          currentPeriodStartsAt: now,
          planId,
          status: input.action === "grant" ? "active" : "cancelled",
          tenantId: target.tenantId,
        },
        tenantId: target.tenantId,
        type:
          input.action === "grant"
            ? "subscription_activated"
            : "subscription_cancelled",
      })
      if (result.providerEvent.status !== "processed")
        throw new QaTestEntitlementError("The QA test plan was not applied.")
      return getQaTestEntitlement(tx, { tenantId: target.tenantId })
    },
    { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 },
  )
}
