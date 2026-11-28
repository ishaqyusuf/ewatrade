import "server-only"

import { prisma } from "@ewatrade/db"
import {
  type StorefrontNextAction,
  type StorefrontState,
  readStorefrontStatus,
} from "@ewatrade/db/storefront-status"
import { isWebsiteDomainsLaunchApproved } from "@ewatrade/db/website-domains-launch-gate"
import { storefrontUrl } from "./storefront-url"

export type { StorefrontNextAction, StorefrontState }

/** Overview and mobile share this shape (`storefront.status`); dates are ISO. */
export type StorefrontStatusView = {
  state: StorefrontState
  nextAction: StorefrontNextAction
  /** Where customers should go: an active custom domain, else the free address. */
  url: string
  publishedAt: string | null
  unpublishedChanges: boolean
  /** Website orders plus service requests waiting for a reply. */
  waiting: number
  pendingDomain: { hostname: string; status: string } | null
}

export type StorefrontSummary = {
  state: StorefrontState
  /** The platform address customers use (slug subdomain). */
  url: string
  storeName: string | null
  /** When the live design was published (ISO). */
  publishedAt: string | null
  /** Saved Studio changes that are not live yet. */
  unpublishedChanges: boolean
  /** Items the owner hid from the online store in this Store. */
  hiddenItems: number
  /** Website orders and service requests waiting for a reply. */
  toReview: number
  domains: Array<{
    id: string
    hostname: string
    status: string
    isPrimary: boolean
  }>
}

/**
 * Overview store card, Owner/Admin only (the caller checks the role): the
 * shared status read, 4 SQL (3 with domains off).
 */
export async function getStorefrontStatusView(input: {
  tenantId: string
  tenantSlug: string
  storeIds: readonly string[]
}): Promise<StorefrontStatusView> {
  const status = await readStorefrontStatus(prisma, {
    tenantId: input.tenantId,
    storeIds: input.storeIds,
    domainsEnabled: isWebsiteDomainsLaunchApproved(),
  })
  return {
    state: status.state,
    nextAction: status.nextAction,
    url: status.customDomain
      ? `https://${status.customDomain}`
      : storefrontUrl(input.tenantSlug),
    publishedAt: status.publishedAt?.toISOString() ?? null,
    unpublishedChanges: status.unpublishedChanges,
    waiting: status.waiting.orders + status.waiting.requests,
    pendingDomain: status.pendingDomain,
  }
}

/**
 * Online store page reads, Owner/Admin only (the page checks the role): the
 * shared status read plus one count of hidden items in the site's Store.
 */
export async function getStorefrontSummary(input: {
  tenantId: string
  tenantSlug: string
  storeIds: readonly string[]
  domainsEnabled: boolean
}): Promise<StorefrontSummary> {
  const [status, site] = await Promise.all([
    readStorefrontStatus(prisma, input),
    prisma.site.findFirst({
      where: { tenantId: input.tenantId, isPrimary: true },
      select: { storeId: true },
    }),
  ])
  const hiddenItems = site
    ? await prisma.catalogStorefrontPolicy.count({
        where: {
          tenantId: input.tenantId,
          storeId: site.storeId,
          unavailable: true,
          catalogItem: { archivedAt: null },
        },
      })
    : 0
  return {
    state: status.state,
    url: storefrontUrl(input.tenantSlug),
    storeName: status.storeName,
    publishedAt: status.publishedAt?.toISOString() ?? null,
    unpublishedChanges: status.unpublishedChanges,
    hiddenItems,
    toReview: status.waiting.orders + status.waiting.requests,
    domains: status.domains,
  }
}
