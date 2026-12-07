import { createHash } from "node:crypto"
import {
  getQaPolicy,
  managedQaIdentity,
} from "@ewatrade/utils/qa-policy-server"
import { Prisma, type PrismaClient } from "../../generated/prisma/client"
import type { DbClient } from "./types"

export type QaPurgeCounts = {
  files: number
  fileBytes: number
  memberships: number
  stores: number
  tenants: number
  users: number
}

export class QaPurgeBankConnectionError extends Error {
  constructor() {
    super("Bank connection history blocks QA deletion.")
    this.name = "QaPurgeBankConnectionError"
  }
}

function configuredQaDomains() {
  const raw = process.env.EMAIL_QA_DOMAIN_ROUTES?.trim()
  if (!raw) return new Set<string>()

  const parsed = JSON.parse(raw) as Record<string, unknown>
  return new Set(Object.keys(parsed).map((domain) => domain.toLowerCase()))
}

export function configuredQaDomainForEmail(email: string) {
  const domain = email.trim().toLowerCase().split("@").pop() ?? ""
  return configuredQaDomains().has(domain) ? domain : null
}

export async function managedQaDomainForEmail(email: string) {
  return (await managedQaIdentity({ email }))?.qa ?? null
}

export async function assertQaTenantIdentity(
  db: DbClient,
  input: { email: string; tenantId: string },
) {
  const tenant = await db.tenant.findUnique({
    where: { id: input.tenantId },
    select: { dataClassification: true, qaSourceDomain: true },
  })
  if (!tenant) throw new Error("Tenant not found.")

  const domain = input.email.trim().toLowerCase().split("@").pop() ?? ""
  if (tenant.dataClassification === "QA" && domain !== tenant.qaSourceDomain) {
    throw new Error("Normal identities cannot join a QA tenant.")
  }
  if (tenant.dataClassification === "LIVE" && domain.endsWith(".test")) {
    throw new Error("QA identities cannot join a live tenant.")
  }
}

/**
 * LIVE businesses whose active owner signs in with a managed QA email domain.
 * The policy's domains filter in SQL, so the scan never reads every business.
 */
export async function discoverQaTenantCandidates(db: DbClient) {
  const domains = [
    ...new Set((await getQaPolicy()).entries.map((entry) => entry.qa)),
  ].filter(Boolean)
  if (!domains.length) return []
  const ownerMatch = {
    role: "OWNER" as const,
    status: "ACTIVE" as const,
    user: {
      OR: domains.map((domain) => ({
        email: { endsWith: `@${domain}`, mode: "insensitive" as const },
      })),
    },
  }
  const tenants = await db.tenant.findMany({
    where: {
      dataClassification: "LIVE",
      qaPurgeStartedAt: null,
      users: { some: ownerMatch },
    },
    select: {
      id: true,
      name: true,
      slug: true,
      createdAt: true,
      users: {
        where: ownerMatch,
        select: { user: { select: { email: true } } },
        take: 1,
      },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  })
  return tenants.flatMap((tenant) => {
    const email = tenant.users[0]?.user.email.toLowerCase() ?? ""
    const qaSourceDomain = domains.find((domain) =>
      email.endsWith(`@${domain}`),
    )
    return qaSourceDomain
      ? [
          {
            id: tenant.id,
            name: tenant.name,
            slug: tenant.slug,
            qaSourceDomain,
            createdAt: tenant.createdAt,
          },
        ]
      : []
  })
}

export async function adoptQaTenantCandidates(
  db: DbClient,
  tenantIds: string[],
) {
  const candidates = await discoverQaTenantCandidates(db)
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]))
  if (tenantIds.some((tenantId) => !byId.has(tenantId))) {
    throw new Error("A selected tenant no longer qualifies as QA.")
  }

  await db.$transaction(
    tenantIds.map((tenantId) =>
      db.tenant.update({
        where: { id: tenantId, dataClassification: "LIVE" },
        data: {
          dataClassification: "QA",
          qaMarkedAt: new Date(),
          qaSourceDomain: byId.get(tenantId)?.qaSourceDomain,
        },
      }),
    ),
  )

  return { adoptedCount: tenantIds.length }
}

/**
 * Shopping errand data (malls, products, price memory, trips and the runner's
 * membership) is the thing a Preview field test measures, so a business with
 * Shopping switched on or any Shopping records is never purged.
 */
export const keepsShoppingData = {
  OR: [
    { shoppingSetting: { is: { enabled: true } } },
    { shoppingMalls: { some: {} } },
    { shoppingProducts: { some: {} } },
    // Private runner access codes only: public shop codes are not PoC data.
    { shoppingCodes: { some: { kind: "SHOPPING_ACCESS" } } },
  ],
} satisfies Prisma.TenantWhereInput

export async function previewQaPurge(db: DbClient) {
  const tenants = await db.tenant.findMany({
    where: { dataClassification: "QA", NOT: keepsShoppingData },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      slug: true,
      qaSourceDomain: true,
      updatedAt: true,
      subscription: {
        select: {
          provider: true,
          status: true,
          billingSubscriptionId: true,
        },
      },
      domainOrders: {
        where: {
          OR: [{ paidAt: { not: null } }, { registeredAt: { not: null } }],
        },
        select: { id: true },
      },
      bankConnections: { select: { id: true }, take: 1 },
    },
  })
  const tenantIds = tenants.map((tenant) => tenant.id)
  const [memberships, stores, users] = tenantIds.length
    ? await Promise.all([
        db.membership.count({ where: { tenantId: { in: tenantIds } } }),
        db.store.count({ where: { tenantId: { in: tenantIds } } }),
        db.user.count({
          where: { memberships: { some: { tenantId: { in: tenantIds } } } },
        }),
      ])
    : [0, 0, 0]
  const blockers = tenants.flatMap((tenant) => {
    const entries: Array<{
      category:
        | "live_subscription"
        | "purchased_domain"
        | "bank_connection_history"
      tenantId: string
      tenantName: string
    }> = []
    if (
      tenant.subscription?.provider !== "NONE" &&
      ["ACTIVE", "PAST_DUE"].includes(tenant.subscription?.status ?? "") &&
      tenant.subscription?.billingSubscriptionId
    ) {
      entries.push({
        category: "live_subscription",
        tenantId: tenant.id,
        tenantName: tenant.name,
      })
    }
    if (tenant.domainOrders.length > 0) {
      entries.push({
        category: "purchased_domain",
        tenantId: tenant.id,
        tenantName: tenant.name,
      })
    }
    if (tenant.bankConnections.length > 0) {
      entries.push({
        category: "bank_connection_history",
        tenantId: tenant.id,
        tenantName: tenant.name,
      })
    }
    return entries
  })
  const fingerprint = createHash("sha256")
    .update(
      tenants
        .map((tenant) => `${tenant.id}:${tenant.updatedAt.toISOString()}`)
        .join("|"),
    )
    .digest("hex")

  return {
    blockers,
    counts: {
      files: 0,
      fileBytes: 0,
      memberships,
      stores,
      tenants: tenants.length,
      users,
    } satisfies QaPurgeCounts,
    fingerprint,
    tenants: tenants.map(
      ({
        bankConnections: _banks,
        domainOrders: _domains,
        subscription: _subscription,
        updatedAt: _updatedAt,
        ...tenant
      }) => tenant,
    ),
  }
}

export async function createQaPurgeRun(db: DbClient, actorUserId: string) {
  return db.qaPurgeRun.create({
    data: {
      activeKey: "global",
      requestedByUserId: actorUserId,
      status: "QUEUED",
    },
  })
}

export async function getQaPurgeRun(db: DbClient, id: string) {
  return db.qaPurgeRun.findUnique({ where: { id } })
}

export async function beginQaPurge(db: DbClient, runId: string) {
  const preview = await previewQaPurge(db)
  if (preview.blockers.length) {
    await db.qaPurgeRun.update({
      where: { id: runId, status: "QUEUED" },
      data: {
        activeKey: null,
        completedAt: new Date(),
        errorCategory: "live_provider_resource",
        status: "BLOCKED",
      },
    })
    throw new Error("Live provider resources block QA deletion.")
  }

  const startedAt = new Date()
  await db.$transaction([
    db.qaPurgeRun.update({
      where: { id: runId, status: "QUEUED" },
      data: { startedAt, status: "RUNNING" },
    }),
    db.tenant.updateMany({
      where: { id: { in: preview.tenants.map((tenant) => tenant.id) } },
      data: { qaPurgeStartedAt: startedAt },
    }),
  ])
  return preview
}

export async function deleteQaTenant(db: PrismaClient, tenantId: string) {
  const userIds = (
    await db.membership.findMany({
      where: { tenantId },
      select: { userId: true },
    })
  ).map((membership) => membership.userId)

  // QA deletion is metadata-only; no QA object path is ever sent to Blob.
  // Lock Tenant before assets, matching upload/attachment authorization ordering.
  await db.$transaction(
    async (tx) => {
      const [tenant] = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id" FROM "Tenant" WHERE "id"=${tenantId}
      AND "dataClassification"='QA' AND "qaPurgeStartedAt" IS NOT NULL FOR UPDATE
    `)
      if (!tenant) throw new Error("QA purge scope unavailable.")
      if (
        await tx.tenant.findFirst({
          where: { id: tenantId, ...keepsShoppingData },
          select: { id: true },
        })
      )
        throw new Error("Shopping data keeps this QA business out of purges.")
      // Historical provider ownership in a relabeled QA Tenant requires review.
      if (
        await tx.bankConnection.findFirst({
          where: { tenantId },
          select: { id: true },
        })
      )
        throw new QaPurgeBankConnectionError()
      if (
        (await tx.catalogPhotoAsset.count({
          where: {
            tenantId,
            OR: [
              { storagePath: { not: null } },
              { storageStoreId: { not: null } },
            ],
          },
        })) ||
        (await tx.catalogPhotoDerivative.count({ where: { tenantId } }))
      )
        throw new Error("Catalog provider ownership blocks QA deletion.")
      await tx.catalogPhotoAsset.deleteMany({ where: { tenantId } })
      await tx.bankConnectionSetup.deleteMany({ where: { tenantId } })
      await tx.tenant.delete({
        where: {
          id: tenantId,
          dataClassification: "QA",
          qaPurgeStartedAt: { not: null },
        },
      })
    },
    { maxWait: 10_000, timeout: 30_000 },
  )
  await db.user.deleteMany({
    where: {
      id: { in: userIds },
      memberships: { none: {} },
      isPlatformAdmin: false,
    },
  })
}

export async function finishQaPurge(
  db: DbClient,
  input: {
    counts: QaPurgeCounts
    errorCategory?: string
    runId: string
    status: "COMPLETED" | "FAILED" | "PARTIALLY_COMPLETED"
  },
) {
  return db.qaPurgeRun.update({
    where: { id: input.runId },
    data: {
      activeKey: null,
      completedAt: new Date(),
      deletedCounts: input.counts,
      errorCategory: input.errorCategory,
      status: input.status,
    },
  })
}
