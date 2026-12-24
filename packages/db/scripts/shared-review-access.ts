import { randomUUID } from "node:crypto"
import { prisma } from "../src/client"
import { lockOwnerBillingAccount } from "../src/queries/owner-billing/prisma-repository"
import { appStoreReviewOwnerIds } from "../src/queries/owner-billing/review-environment"
import { playReviewSubscriptionId } from "../src/queries/play-reviewer-entitlement"
import {
  getRetailOpsSubscriptionSnapshot,
  processRetailOpsBillingProviderEvent,
} from "../src/queries/retail-ops-subscriptions"

// The shared review owner has historical sandbox coverage. Never replace it,
// reuse a legacy demo owner, or turn a real purchase into a promotional grant.
export function eligible(
  input: {
    name: string
    slug: string
    isActive: boolean
    members: string[]
    owner: string
    verified: boolean
    orders: number
    items: number
    receipts: number
    subscription: unknown
    coverageOwner: string
    store: {
      provider: string
      environment: string
      status: string
      currentPeriodEndsAt: Date
    } | null
  },
  now: Date,
) {
  const s = input.store
  return (
    input.name === "EwaTrade Review" &&
    /^ewatrade-review(?:-[a-z0-9-]+)?$/.test(input.slug) &&
    input.isActive &&
    input.verified &&
    input.members.length === 1 &&
    input.members[0] === input.owner &&
    input.owner === input.coverageOwner &&
    input.orders === 0 &&
    input.items === 3 &&
    input.receipts === 0 &&
    !input.subscription &&
    s?.provider === "APP_STORE" &&
    s.environment === "sandbox" &&
    s.status === "CANCELLED" &&
    s.currentPeriodEndsAt < now
  )
}
async function run() {
  const ids = appStoreReviewOwnerIds()
  const owner = ids[0]
  if (!owner || ids.length !== 1)
    throw Error("A single configured Production reviewer is required")
  const account = await prisma.ownerBillingAccount.findUniqueOrThrow({
    where: { ownerUserId: owner },
    select: { id: true },
  })
  const execute = process.argv.includes("--apply")
  return prisma.$transaction(
    async (tx) => {
      await lockOwnerBillingAccount(tx, account.id)
      const memberships = await tx.membership.findMany({
        where: { userId: owner, role: "OWNER", status: "ACTIVE" },
        take: 2,
        select: { tenantId: true, user: { select: { emailVerified: true } } },
      })
      const tenantId = memberships[0]?.tenantId
      if (!tenantId || memberships.length !== 1)
        throw Error("Reviewer business is ambiguous")
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`owner-billing-tenant:${tenantId}`},0))`
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: {
          name: true,
          slug: true,
          isActive: true,
          users: {
            where: { status: { in: ["ACTIVE", "INVITED", "SUSPENDED"] } },
            take: 2,
            select: { userId: true },
          },
          subscription: { select: { id: true } },
          storeSubscriptionPurchases: { take: 1, select: { id: true } },
        },
      })
      const coverage = await tx.ownerBusinessCoverage.findUniqueOrThrow({
        where: { activeTenantId: tenantId },
        select: {
          account: {
            select: { id: true, ownerUserId: true, subscription: true },
          },
        },
      })
      const now = new Date()
      const items = await tx.catalogItem.count({ where: { tenantId } })
      const orders = await tx.commercialOrder.count({ where: { tenantId } })
      if (
        account.id !== coverage.account.id ||
        !eligible(
          {
            ...tenant,
            members: tenant.users.map((u) => u.userId),
            owner,
            verified: !!memberships[0]?.user.emailVerified,
            orders,
            items,
            receipts: tenant.storeSubscriptionPurchases.length,
            coverageOwner: coverage.account.ownerUserId,
            store: coverage.account.subscription,
          },
          now,
        )
      )
        throw Error("Reviewer checks refused this grant")
      const before = await getRetailOpsSubscriptionSnapshot(tx, { tenantId })
      if (before.plan.id !== "free") throw Error("Expected Free before grant")
      if (!execute) return { eligible: true, plan: before.plan.id, days: 30 }
      if (process.env.REVIEW_DEMO_APPROVED !== "true")
        throw Error("Explicit approval required")
      // Avoid any updates to existing global plan definitions.
      if (await tx.subscriptionPlan.findUnique({ where: { key: "pro" } }))
        throw Error("Recheck existing Pro plan before applying")
      const expires = new Date(now.getTime() + 30 * 86400000)
      const event = await processRetailOpsBillingProviderEvent(tx, {
        provider: "manual",
        eventId: `play-review:${tenantId}:grant:${randomUUID()}`,
        type: "subscription_activated",
        tenantId,
        metadata: { purpose: "shared_store_review", action: "grant" },
        subscription: {
          tenantId,
          billingSubscriptionId: playReviewSubscriptionId(tenantId),
          currentPeriodStartsAt: now,
          currentPeriodEndsAt: expires,
          cancelAtPeriodEnd: true,
          planId: "pro",
          status: "active",
        },
      })
      const after = await getRetailOpsSubscriptionSnapshot(tx, { tenantId })
      if (
        event.providerEvent.status !== "processed" ||
        after.subscription.source !== "tenant_subscription" ||
        after.plan.id !== "pro" ||
        after.subscription.status !== "active" ||
        after.subscription.currentPeriodEndsAt !== expires.toISOString()
      )
        throw Error("Reviewer validation failed")
      return { active: true, plan: after.plan.id, expires }
    },
    { isolationLevel: "Serializable", timeout: 30000 },
  )
}
if (import.meta.main)
  try {
    console.log(await run())
  } catch (e) {
    console.error(
      e instanceof Error && e.name === "Error"
        ? e.message.slice(0, 65)
        : "Review transaction refused",
    )
    process.exitCode = 1
  } finally {
    await prisma.$disconnect()
  }
