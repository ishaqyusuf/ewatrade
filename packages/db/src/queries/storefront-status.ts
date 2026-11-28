import type { PrismaClient } from "../../generated/prisma/client"

/** What a customer gets at the store address right now. */
export type StorefrontState = "none" | "draft" | "live" | "paused"

/**
 * The one thing the owner should do next. Every status surface (Overview,
 * mobile Home, Online store page, assistant) shows this instead of deriving
 * its own rule.
 */
export type StorefrontNextAction =
  | "set_up"
  | "publish"
  | "unpause"
  | "publish_changes"
  | "fix_domain"
  | "share"

export type StorefrontDomainFact = {
  id: string
  hostname: string
  status: string
  isPrimary: boolean
}

export type StorefrontStatus = {
  state: StorefrontState
  nextAction: StorefrontNextAction
  storeName: string | null
  publishedAt: Date | null
  /** Saved Studio changes that are not live yet. */
  unpublishedChanges: boolean
  /** Publish preconditions (CAS): pass these back to `storefront.publish`. */
  site: {
    id: string
    draftRevision: number
    activeReleaseId: string | null
  } | null
  /** The live design's exact template pin. */
  template: { key: string; version: string } | null
  /** An ACTIVE custom domain; customers should be sent here. */
  customDomain: string | null
  /** The newest custom domain that is not working yet. */
  pendingDomain: { hostname: string; status: string } | null
  domains: StorefrontDomainFact[]
  waiting: { orders: number; requests: number }
}

export type StorefrontStatusRows = {
  site: {
    id: string
    activeReleaseId: string | null
    status: string
    draftRevision: number
    store: { name: string; status: string }
    activeRelease: {
      draftRevision: number
      createdAt: Date
      templateKey: string
      templateVersion: string
    } | null
  } | null
  domains: StorefrontDomainFact[]
  orders: number
  requests: number
}

/**
 * Pure state rule. Live mirrors the public loader: a published primary Site
 * with an active release in an active Store.
 */
export function deriveStorefrontStatus(
  rows: StorefrontStatusRows,
): StorefrontStatus {
  const { site } = rows
  const release = site?.activeRelease ?? null
  const live =
    site?.status === "PUBLISHED" &&
    release !== null &&
    site.store.status === "ACTIVE"
  const state: StorefrontState = !site
    ? "none"
    : live
      ? "live"
      : release && site.status === "PUBLISHED"
        ? "paused"
        : "draft"
  const unpublishedChanges =
    !!site && !!release && site.draftRevision > release.draftRevision
  const active = rows.domains.find((domain) => domain.status === "ACTIVE")
  const pending = active
    ? null
    : (rows.domains.find((domain) => domain.status !== "ACTIVE") ?? null)
  const nextAction: StorefrontNextAction =
    state === "none"
      ? "set_up"
      : state === "draft"
        ? "publish"
        : state === "paused"
          ? "unpause"
          : unpublishedChanges
            ? "publish_changes"
            : pending?.status === "FAILED"
              ? "fix_domain"
              : "share"
  return {
    state,
    nextAction,
    storeName: site?.store.name ?? null,
    publishedAt: release?.createdAt ?? null,
    unpublishedChanges,
    site: site
      ? {
          id: site.id,
          draftRevision: site.draftRevision,
          activeReleaseId: site.activeReleaseId,
        }
      : null,
    template: release
      ? { key: release.templateKey, version: release.templateVersion }
      : null,
    customDomain: active?.hostname ?? null,
    pendingDomain: pending
      ? { hostname: pending.hostname, status: pending.status }
      : null,
    domains: rows.domains,
    waiting: { orders: rows.orders, requests: rows.requests },
  }
}

/**
 * Owner/Admin storefront status in one parallel round trip (4 SQL, 3 when
 * domains are off). Callers check the role and pass the stores the actor may
 * see; this read adds no authority.
 */
export async function readStorefrontStatus(
  db: Pick<
    PrismaClient,
    | "site"
    | "domainConnection"
    | "storefrontOrderRequest"
    | "storefrontServiceRequestContext"
  >,
  input: {
    tenantId: string
    storeIds: readonly string[]
    domainsEnabled: boolean
  },
): Promise<StorefrontStatus> {
  const storeIds = [...input.storeIds]
  const [site, domains, orders, requests] = await Promise.all([
    db.site.findFirst({
      where: { tenantId: input.tenantId, isPrimary: true },
      select: {
        id: true,
        activeReleaseId: true,
        status: true,
        draftRevision: true,
        store: { select: { name: true, status: true } },
        activeRelease: {
          select: {
            draftRevision: true,
            createdAt: true,
            templateKey: true,
            templateVersion: true,
          },
        },
      },
    }),
    input.domainsEnabled
      ? db.domainConnection.findMany({
          where: { tenantId: input.tenantId, status: { not: "DISCONNECTED" } },
          select: { id: true, hostname: true, status: true, isPrimary: true },
          orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
          take: 5,
        })
      : Promise.resolve([]),
    storeIds.length
      ? db.storefrontOrderRequest.count({
          where: {
            tenantId: input.tenantId,
            storeId: { in: storeIds },
            status: "SUBMITTED",
          },
        })
      : Promise.resolve(0),
    storeIds.length
      ? db.storefrontServiceRequestContext.count({
          where: {
            tenantId: input.tenantId,
            serviceRequest: { storeId: { in: storeIds }, status: "SUBMITTED" },
          },
        })
      : Promise.resolve(0),
  ])
  return deriveStorefrontStatus({ site, domains, orders, requests })
}
