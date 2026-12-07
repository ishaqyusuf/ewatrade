import { catalogPublicPhotoProviderFilter } from "@ewatrade/catalog/photo-qa-policy"
import { STOREFRONT_RESOURCE_LIMITS } from "@ewatrade/storefront-contracts/resources"
import { summaryAverage } from "@ewatrade/storefront-contracts/reviews"
import {
  isHostedPreviewQaStorefrontHost,
  isLocalStorefrontPreviewHost,
  normalizeHostname,
  resolveTenantDomain,
  stripPort,
} from "@ewatrade/utils"
import { publicBusinessLogo } from "@ewatrade/utils/business-logo"
import { isValidStoreLink } from "@ewatrade/utils/store-link"
import type { Prisma } from "../../generated/prisma/client"
import {
  catalogPhotoUsage,
  catalogPhotoUsageSelect,
} from "./catalog-photo-usage"
import { saleEligibleCatalogItem } from "./product-usage"
import {
  publicItemAvailability,
  publicLowStockQuantity,
  publicOptionPrice,
  publicStockAvailability,
  publicStockState,
  publicStorefrontOptionName,
  publicStorefrontWhatsAppPhone,
} from "./public-storefront-display"
import {
  type PublicStorefrontQuery,
  applyCappedListing,
  decodePublicListingCursor,
  encodePublicListingCursor,
  normalizePublicListing,
  publicBucketOrderedIdsSql,
  publicListingBinding,
  publicListingSearchWhere,
  publicPriceSortedIdsSql,
} from "./public-storefront-listing"
import { getStorefrontServiceRequestEntry } from "./public-storefront-service-request"
import {
  type RetailOpsPlanId,
  findRetailOpsPlan,
  planAllowsStorefrontRequests,
  planHasFeature,
} from "./retail-ops-subscription-plans"
import {
  getRetailOpsOwnerPlanId,
  projectDurableReviewerAccess,
  projectDurableStoreAccess,
  resolveRetailOpsPlanId,
} from "./retail-ops-subscriptions"
import type { DbClient } from "./types"

/** Starts an independent read now; awaiting it rethrows, an unused failure is ignored. */
function eagerRead<T>(read: () => Promise<T>) {
  const promise = (async () => read())()
  promise.catch(() => {})
  return promise
}

/** Resolve the actual request authority; never consume client x-tenant-slug headers. */
export async function getPublicStorefrontForHost(
  db: DbClient,
  host: string,
  after?: string,
  options: PublicStorefrontQuery = {},
) {
  const authority = await resolveStorefrontHostAuthority(db, host)
  if (!authority) return null
  return readStorefront(
    db,
    authority.slug,
    after,
    authority.localQaPreview,
    options,
  )
}

/** Verified request Host → tenant slug (platform subdomain or verified custom hostname). */
export async function resolveStorefrontHostAuthority(
  db: DbClient,
  host: string,
) {
  const hostname = stripPort(normalizeHostname(host))
  const resolution = resolveTenantDomain(hostname, {
    platformDomain: process.env.NEXT_PUBLIC_PLATFORM_DOMAIN ?? "ewatrade.com",
  })
  if (resolution.kind !== "tenant" || resolution.surface !== "storefront")
    return null
  let slug = resolution.tenantSlug
  if (resolution.isCustomDomain) {
    const registered = await db.tenantHostname.findFirst({
      where: {
        hostname,
        surface: "STOREFRONT",
        isCustom: true,
        verifiedAt: { not: null },
        tenant: { isActive: true, dataClassification: "LIVE" },
      },
      select: { tenant: { select: { slug: true } } },
    })
    slug = registered?.tenant.slug ?? null
  }
  if (!slug || !isValidStoreLink(slug)) return null
  return {
    slug,
    // QA stores show on local dev hosts and on hosted Preview `-qa` hosts only.
    localQaPreview:
      isLocalStorefrontPreviewHost(hostname, process.env) ||
      isHostedPreviewQaStorefrontHost(hostname, process.env),
  }
}

/** Only active sellable entries with explicitly enabled Store availability are public. */
export async function getPublicStorefront(
  db: DbClient,
  slug: string,
  after?: string,
  options: PublicStorefrontQuery = {},
) {
  return readStorefront(db, slug, after, false, options)
}

/**
 * Factory path: verified Host → tenant → injected trusted Site resolver → that
 * Site's Store. The Store is matched inside the host tenant and never falls back
 * to the oldest active Store; any miss is null.
 */
export async function getPublicStorefrontForSite<T extends { storeId: string }>(
  db: DbClient,
  host: string,
  resolveSite: (tenantId: string) => Promise<T | null>,
  after?: string,
  options: PublicStorefrontQuery = {},
  /** Derived from the resolved Site's published release, never from the request. */
  projection: (site: T) => PublicItemProjection = () => ({}),
) {
  const context = await resolvePublicStorefrontForSite(db, host, resolveSite)
  if (!context) return null
  const storefront = await readPublicStorefrontFromContext(
    db,
    context.business,
    after,
    options,
    projection(context.site),
  )
  return storefront ? { site: context.site, storefront } : null
}

/** Server-owned context for one request. Never accept this object from a client. */
export async function resolvePublicStorefrontForSite<
  T extends { storeId: string },
>(
  db: DbClient,
  host: string,
  resolveSite: (tenantId: string) => Promise<T | null>,
) {
  const authority = await resolveStorefrontHostAuthority(db, host)
  if (!authority) return null
  const tenant = await db.tenant.findFirst({
    where: {
      slug: authority.slug,
      isActive: true,
      dataClassification: authority.localQaPreview
        ? { in: ["LIVE", "QA"] }
        : "LIVE",
    },
    select: { id: true },
  })
  const site = tenant ? await resolveSite(tenant.id) : null
  if (!site) return null
  const business = await readStorefrontBusiness(
    db,
    authority.slug,
    authority.localQaPreview,
    site.storeId,
  )
  return business ? { site, business } : null
}

/**
 * Private design preview only. The authenticated domain command must first lock
 * and authorize this exact Tenant/Store; never expose this as an anonymous API.
 * Uses the public eligibility/pricing projection, including QA for its own owner.
 */
export async function getScopedStorefrontDesignPreview(
  db: DbClient,
  scope: { tenantId: string; storeId: string },
  options: PublicStorefrontQuery & { after?: string } = {},
  /** From the previewed compositions; each design is re-gated at projection. */
  projection: PublicItemProjection = {},
) {
  const tenant = await db.tenant.findUnique({
    where: { id: scope.tenantId },
    select: { slug: true },
  })
  return tenant
    ? readStorefront(
        db,
        tenant.slug,
        options.after,
        true,
        options,
        scope.storeId,
        projection,
      )
    : null
}

/** Public offering eligibility for one Store. Shared by reads and purchase rechecks. */
export function publicOfferingWhere(tenantId: string, storeId: string) {
  return {
    tenantId,
    status: "ACTIVE" as const,
    archivedAt: null,
    variant: { status: "ACTIVE" as const, archivedAt: null },
    storeAvailability: { some: { storeId, isAvailable: true } },
  } satisfies Prisma.SellableOfferingWhereInput
}

/** Owner-listed products of a Store on the platform-hosted (no-Site) catalog. */
export function platformListedItemWhere(tenantId: string, storeId: string) {
  return {
    kind: "PRODUCT" as const,
    storefrontPolicies: {
      some: { tenantId, storeId, platformListed: true },
    },
  } satisfies Prisma.CatalogItemWhereInput
}

/** Public catalog item eligibility (before any plan cap). */
export function publicCatalogItemWhere(tenantId: string, storeId: string) {
  return {
    ...saleEligibleCatalogItem,
    tenantId,
    status: "ACTIVE" as const,
    archivedAt: null,
    offerings: { some: publicOfferingWhere(tenantId, storeId) },
    // Hidden from the online store only; POS availability is unaffected.
    storefrontPolicies: {
      none: { tenantId, storeId, hiddenOnStorefront: true },
    },
  } satisfies Prisma.CatalogItemWhereInput
}

/**
 * Mode facts for templates that adapt to the business: every currently public
 * offering (respecting the plan cap), never order history. Called only by hosts
 * that need it, so other templates' reads are unchanged.
 */
export async function countPublicStorefrontOfferings(
  db: DbClient,
  input: { tenantId: string; storeId: string; storefrontItems: number | null },
) {
  const where = publicCatalogItemWhere(input.tenantId, input.storeId)
  if (input.storefrontItems === null) {
    const [products, services] = await Promise.all([
      db.catalogItem.count({ where: { AND: [where, { kind: "PRODUCT" }] } }),
      db.catalogItem.count({ where: { AND: [where, { kind: "SERVICE" }] } }),
    ])
    return { products, services }
  }
  const capped = await db.catalogItem.findMany({
    where,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: input.storefrontItems,
    select: { kind: true },
  })
  return {
    products: capped.filter((item) => item.kind === "PRODUCT").length,
    services: capped.filter((item) => item.kind === "SERVICE").length,
  }
}

type PublicItemRow<S extends Prisma.CatalogItemSelect> =
  Prisma.CatalogItemGetPayload<{ select: S }>

/**
 * Server-decided extras for one public read. `lowStockCounts` must come from the
 * published (or authenticated preview) composition via `publicLowStockCountsEnabled`,
 * never from request input. Off by default.
 */
export type PublicItemProjection = {
  lowStockCounts?: boolean
  /** Trusted server projection only; customer/public request input cannot select it. */
  catalog?: "none" | "detail"
  /**
   * Platform-hosted catalog: narrows every read to products the owner listed
   * there. Server-decided only, never from request input.
   */
  platformListed?: boolean
}

/** Same-origin path of the existing public photo route; the host proxies it to
 * the API. `v` pins the reviewed display digest, so a matching response is
 * immutable for browsers; add `variant=card|thumbnail` for smaller sizes. */
export function publicCatalogPhotoPath(
  storeId: string,
  assetId: string,
  displayDigest?: string | null,
) {
  const path = `/api/catalog/public/stores/${encodeURIComponent(storeId)}/photos/${encodeURIComponent(assetId)}`
  return displayDigest && /^[a-f0-9]{64}$/.test(displayDigest)
    ? `${path}?v=${displayDigest.slice(0, 16)}`
    : path
}

/**
 * Attached photos that `getCatalogPublicPhotoTarget` can serve for this
 * Store: approved with a complete review verdict, bytes present, LIVE active tenant
 * not being purged, ACTIVE Store with a published Site. The item's own public
 * eligibility comes from the reader's item/offering filters. Only the asset ID leaves
 * the database; delivery re-checks everything and the page falls back to artwork.
 */
function publicPhotoAssetSelect(storeId: string, platformListed = false) {
  return {
    where: {
      ...catalogPublicPhotoProviderFilter(),
      storeId,
      state: "APPROVED" as const,
      approvedAt: { not: null },
      reviewedAt: { not: null },
      reviewProvider: { not: null },
      reviewPolicyVersion: { not: null },
      reviewDisplayDigest: { not: null },
      bytesDeletedAt: null,
      uploadedAt: { not: null },
      storagePath: { not: null },
      attachedAt: { not: null },
      tenant: {
        isActive: true,
        qaPurgeStartedAt: null,
      },
      // The platform catalog reader only reaches owner-listed products, so it
      // accepts a listed Store in place of a published Site.
      store: platformListed
        ? {
            status: "ACTIVE" as const,
            OR: [
              { sites: { some: { status: "PUBLISHED" as const } } },
              { publicCatalogListedAt: { not: null } },
            ],
          }
        : {
            status: "ACTIVE" as const,
            sites: { some: { status: "PUBLISHED" as const } },
          },
    },
    orderBy: [{ sortOrder: "asc" as const }, { id: "asc" as const }],
    take: 8,
    select: {
      id: true,
      reviewDisplayDigest: true,
      ...catalogPhotoUsageSelect,
    },
  }
}

/** Items per parallel page re-read: a full 50-item page reads as two halves. */
const PAGE_READ_CHUNK = 25

/** The one public item select + projection, shared by every public catalog read. */
/** Published reviews only (the summary never counts hidden ones). */
function publicItemRating(
  kind: string,
  summary: { reviewCount: number; ratingSum: number } | null,
) {
  if (kind !== "PRODUCT" || !summary || summary.reviewCount < 1) return {}
  const average = summaryAverage(summary.ratingSum, summary.reviewCount)
  return average === null
    ? {}
    : { rating: { average, count: summary.reviewCount } }
}

function publicItemReader(
  tenantId: string,
  store: { id: string; currencyCode: string },
  offeringWhere: Prisma.SellableOfferingWhereInput,
  projection: PublicItemProjection = {},
) {
  const select = {
    photoAssets: publicPhotoAssetSelect(
      store.id,
      projection.platformListed === true,
    ),
    storefrontPolicies: {
      where: { tenantId, storeId: store.id },
      take: 1,
      select: { unavailable: true, allowBookAhead: true },
    },
    id: true,
    name: true,
    kind: true,
    description: true,
    category: true,
    categoryRecord: { select: { id: true, label: true } },
    illustrations: {
      where: { tenantId: tenantId, storeId: store.id },
      take: 1,
      select: { illustrationId: true },
    },
    product: { select: { lowStockLevel: true } },
    // One batched relation read for the page, never a query per item.
    productReviewSummary: { select: { reviewCount: true, ratingSum: true } },
    offerings: {
      where: offeringWhere,
      orderBy: [{ sortOrder: "asc" as const }, { id: "asc" as const }],
      select: {
        id: true,
        name: true,
        fixedPriceMinor: true,
        currencyCode: true,
        pricingPolicy: true,
        productUnitOffering: {
          select: {
            inventoryUnitId: true,
            inventoryUnit: { select: { name: true, transactionScale: true } },
          },
        },
        serviceOffering: {
          select: {
            quantityScale: true,
            durationMinutes: true,
            bookingPolicy: true,
          },
        },
        variant: {
          select: {
            id: true,
            name: true,
            isDefault: true,
            stockBalanceSources: {
              where: {
                tenantId: tenantId,
                storeId: store.id,
                custodyType: "STORE" as const,
              },
              select: {
                inventoryUnitId: true,
                onHandQuantity: true,
                reservedQuantity: true,
              },
            },
          },
        },
      },
    },
  } satisfies Prisma.CatalogItemSelect
  const projectItem = (
    item: Prisma.CatalogItemGetPayload<{ select: typeof select }>,
  ) => {
    const unavailable = item.storefrontPolicies?.[0]?.unavailable ?? false
    // Opt-in only; computed per option so a count never crosses selling units.
    const lowStockCount = (offering: (typeof item.offerings)[number]) => {
      if (!projection.lowStockCounts || item.kind !== "PRODUCT") return {}
      const unit = offering.productUnitOffering
      const quantity = publicLowStockQuantity(
        offering.variant.stockBalanceSources,
        item.product?.lowStockLevel,
        unit
          ? {
              inventoryUnitId: unit.inventoryUnitId,
              transactionScale: unit.inventoryUnit.transactionScale,
            }
          : null,
      )
      return quantity ? { lowStockQuantity: quantity } : {}
    }
    const photos = (item.photoAssets ?? []).map((photo) => ({
      id: photo.id,
      url: publicCatalogPhotoPath(
        store.id,
        photo.id,
        photo.reviewDisplayDigest,
      ),
      usage: catalogPhotoUsage(photo),
    }))
    const generalPhotos = photos.filter((photo) => photo.usage.includes(null))
    const photo = generalPhotos[0]
    const itemOptions = item.offerings.map((offering) => {
      const optionPhoto = photos.find((photo) =>
        photo.usage.includes(offering.variant.id),
      )
      return {
        id: offering.id,
        ...(optionPhoto ? { photoUrl: optionPhoto.url } : {}),
        name: publicStorefrontOptionName(
          offering.variant.name,
          offering.name,
          offering.variant.isDefault,
        ),
        priceMinor:
          offering.pricingPolicy === "FIXED" ? offering.fixedPriceMinor : null,
        currencyCode: offering.currencyCode,
        availability: unavailable
          ? ("OUT_OF_STOCK" as const)
          : item.kind === "SERVICE"
            ? null
            : publicStockAvailability(offering.variant.stockBalanceSources),
        ...(item.kind === "SERVICE"
          ? {
              unit: {
                label: null,
                scale: Math.min(
                  6,
                  offering.serviceOffering?.quantityScale ?? 0,
                ),
              },
              durationMinutes:
                offering.serviceOffering?.durationMinutes ?? null,
            }
          : {
              stock: publicStockState(
                offering.variant.stockBalanceSources,
                item.product?.lowStockLevel,
              ),
              ...lowStockCount(offering),
              ...(offering.productUnitOffering
                ? {
                    unit: {
                      label:
                        offering.productUnitOffering.inventoryUnit.name.slice(
                          0,
                          40,
                        ),
                      scale: Math.min(
                        6,
                        offering.productUnitOffering.inventoryUnit
                          .transactionScale,
                      ),
                    },
                  }
                : {}),
            }),
      }
    })
    return {
      id: item.id,
      name: item.name,
      kind: item.kind,
      description: item.description,
      category: item.categoryRecord
        ? { id: item.categoryRecord.id, name: item.categoryRecord.label }
        : null,
      illustrationId:
        item.illustrations[0]?.illustrationId ??
        (item.kind === "SERVICE"
          ? "ill-generic-service"
          : "ill-generic-product"),
      ...(photo ? { photoUrl: photo.url } : {}),
      ...publicOptionPrice(itemOptions, store.currencyCode),
      storefrontPolicy: {
        unavailable: item.storefrontPolicies?.[0]?.unavailable ?? false,
        allowBookAhead:
          item.storefrontPolicies?.[0]?.allowBookAhead ??
          (item.kind === "SERVICE" &&
            item.offerings.some(
              (entry) =>
                entry.serviceOffering?.bookingPolicy &&
                entry.serviceOffering.bookingPolicy !== "NOT_BOOKABLE",
            )),
      },
      ...(generalPhotos.length
        ? {
            photos: generalPhotos.map((asset) => ({
              id: asset.id,
              url: asset.url,
              alt: item.name,
            })),
          }
        : {}),
      availability: unavailable
        ? ("OUT_OF_STOCK" as const)
        : publicItemAvailability(itemOptions),
      options: itemOptions,
      ...publicItemRating(item.kind, item.productReviewSummary),
    }
  }
  return { select, projectItem }
}

/**
 * Pinned IDs published sections name, loaded beyond the current page (≤ 32: four
 * sections of up to 8). Uses the
 * same public eligibility; on capped plans only entries inside the cap qualify. Never
 * returns a hidden, archived, off-Store or over-cap item; unknown IDs are dropped.
 */
export async function loadPublicStorefrontPinnedItems(
  db: DbClient,
  input: {
    tenantId: string
    store: { id: string; currencyCode: string }
    ids: readonly string[]
    storefrontItems: number | null
    /** From the published/previewed composition only; see PublicItemProjection. */
    projection?: PublicItemProjection
    /**
     * At most this many IDs (default 32). Eligibility is per ID, so a caller
     * that loads a superset early and narrows it afterwards gets the same rows.
     */
    limit?: number
  },
) {
  const ids = [
    ...new Set(input.ids.filter((id) => /^[A-Za-z0-9_-]{1,128}$/.test(id))),
  ].slice(0, input.limit ?? 32)
  if (!ids.length) return []
  const eligible = publicCatalogItemWhere(input.tenantId, input.store.id)
  let allowed = ids
  if (input.storefrontItems !== null) {
    // The included plan shows the first N eligible entries only.
    const capped = await db.catalogItem.findMany({
      where: eligible,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: input.storefrontItems,
      select: { id: true },
    })
    const inside = new Set(capped.map((row) => row.id))
    allowed = ids.filter((id) => inside.has(id))
    if (!allowed.length) return []
  }
  const { select, projectItem } = publicItemReader(
    input.tenantId,
    input.store,
    publicOfferingWhere(input.tenantId, input.store.id),
    input.projection,
  )
  const rows = await db.catalogItem.findMany({
    where: { AND: [eligible, { id: { in: allowed } }] },
    take: allowed.length,
    select,
  })
  return allowed.flatMap((id) => {
    const row = rows.find((entry) => entry.id === id)
    return row ? [projectItem(row)] : []
  })
}

async function readStorefront(
  db: DbClient,
  slug: string,
  after: string | undefined,
  localQaPreview: boolean,
  options: PublicStorefrontQuery,
  /** Factory loader only: the Site's trusted Store. No oldest-Store fallback. */
  trustedStoreId?: string,
  projection: PublicItemProjection = {},
) {
  const business = await readStorefrontBusiness(
    db,
    slug,
    localQaPreview,
    trustedStoreId,
  )
  return business
    ? readPublicStorefrontFromContext(db, business, after, options, projection)
    : null
}

export const storefrontBusinessTenantSelect = {
  id: true,
  name: true,
  slug: true,
  dataClassification: true,
  timezone: true,
  metadata: true,
  activeLogo: {
    select: { id: true, layout: true, width: true, height: true, state: true },
  },
  subscription: {
    select: {
      plan: { select: { key: true } },
      provider: true,
      status: true,
      billingSubscriptionId: true,
      currentPeriodEndsAt: true,
    },
  },
} satisfies Prisma.TenantSelect

export const storefrontBusinessStoreSelect = {
  id: true,
  description: true,
  currencyCode: true,
  supportPhone: true,
  countryCode: true,
} satisfies Prisma.StoreSelect

async function readStorefrontBusiness(
  db: DbClient,
  slug: string,
  localQaPreview: boolean,
  trustedStoreId?: string,
) {
  const tenant = await db.tenant.findFirst({
    where: {
      slug,
      isActive: true,
      dataClassification: localQaPreview ? { in: ["LIVE", "QA"] } : "LIVE",
    },
    select: {
      ...storefrontBusinessTenantSelect,
      stores: {
        where: {
          status: "ACTIVE",
          ...(trustedStoreId === undefined ? {} : { id: trustedStoreId }),
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: 1,
        select: {
          ...storefrontBusinessStoreSelect,
        },
      },
    },
  })
  const store = tenant?.stores[0]
  if (!tenant || !store) return null
  return projectStorefrontBusiness(
    tenant,
    store,
    localQaPreview,
    await getRetailOpsOwnerPlanId(db, tenant.id),
  )
}

export function projectStorefrontBusiness(
  tenant: Prisma.TenantGetPayload<{
    select: typeof storefrontBusinessTenantSelect
  }>,
  store: Prisma.StoreGetPayload<{
    select: typeof storefrontBusinessStoreSelect
  }>,
  localQaPreview: boolean,
  /** getRetailOpsOwnerPlanId; current coverage outlives a lapsed Tenant receipt. */
  ownerPlanId: RetailOpsPlanId | null,
) {
  if (
    !ownerPlanId &&
    tenant.subscription &&
    (projectDurableStoreAccess(tenant.subscription) === false ||
      projectDurableReviewerAccess(tenant.subscription) === false)
  )
    return null
  const planId = resolveRetailOpsPlanId({
    metadata: tenant.metadata,
    subscription: tenant.subscription,
    ownerPlanId,
  })
  const plan = findRetailOpsPlan(planId)
  if (!plan) return null
  return { tenant, store, planId, plan, localQaPreview }
}

type StorefrontBusiness = NonNullable<
  Awaited<ReturnType<typeof readStorefrontBusiness>>
>

/** Public resources from freshly resolved server context, retaining the exact eligibility policy. */
export async function readPublicStorefrontFromContext(
  db: DbClient,
  business: StorefrontBusiness,
  after?: string,
  options: PublicStorefrontQuery = {},
  projection: PublicItemProjection = {},
) {
  const { tenant, store, planId, plan, localQaPreview } = business
  const offeringWhere = publicOfferingWhere(tenant.id, store.id)
  const limit = plan.limits.storefrontItems ?? 50
  const paidListing = plan.limits.storefrontItems === null
  const validId = (value: unknown): value is string =>
    typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value)
  const category =
    paidListing && validId(options.category) ? options.category : null
  const subcategory =
    category && validId(options.subcategory) ? options.subcategory : null
  const listing = normalizePublicListing(options)
  const eligibleWhere: Prisma.CatalogItemWhereInput = projection.platformListed
    ? {
        AND: [
          publicCatalogItemWhere(tenant.id, store.id),
          platformListedItemWhere(tenant.id, store.id),
        ],
      }
    : publicCatalogItemWhere(tenant.id, store.id)
  const baseWhere = {
    ...eligibleWhere,
    ...(category ? { categoryId: category } : {}),
    ...(subcategory ? { subcategoryId: subcategory } : {}),
  } satisfies Prisma.CatalogItemWhereInput
  // Search narrows only paid listings here; included plans filter after their cap.
  const listWhere: Prisma.CatalogItemWhereInput =
    paidListing && listing.terms.length
      ? { AND: [baseWhere, ...publicListingSearchWhere(listing.terms)] }
      : baseWhere
  const { select, projectItem } = publicItemReader(
    tenant.id,
    store,
    offeringWhere,
    projection,
  )
  type Row = PublicItemRow<typeof select>
  // Independent of the listing, so these share its first round trip.
  const categoriesRead =
    paidListing && projection.catalog === undefined
      ? eagerRead(() =>
          db.catalogCategory.findMany({
            where: {
              tenantId: tenant.id,
              parentId: null,
              items: { some: eligibleWhere },
            },
            select: {
              id: true,
              label: true,
              children: {
                where: { subcategoryItems: { some: eligibleWhere } },
                select: { id: true, label: true },
                orderBy: [{ normalizedLabel: "asc" }, { id: "asc" }],
                take: STOREFRONT_RESOURCE_LIMITS.subcategoriesPerCategory,
              },
            },
            orderBy: [{ normalizedLabel: "asc" }, { id: "asc" }],
          }),
        )
      : null
  const isQaPreview = tenant.dataClassification === "QA"
  // Read alongside the listing; used only when the page shows a service item.
  const serviceRequestEntryRead =
    projection.catalog !== "none" &&
    planAllowsStorefrontRequests(plan) &&
    (!isQaPreview || localQaPreview)
      ? eagerRead(() =>
          getStorefrontServiceRequestEntry(db, {
            tenantId: tenant.id,
            storeId: store.id,
          }),
        )
      : null
  // Paid pagination has two stable buckets, so sold-out items remain last across pages.
  // The bucket order aggregates Store stock in its own query; only sorted listings
  // filtered by availability aggregate it here, keeping quantities in the repository.
  let outVariantIds: string[] = []
  const priceSort = listing.sort?.startsWith("price") ?? false
  const nameSort = listing.sort?.startsWith("name") ?? false
  if (
    projection.catalog === undefined &&
    paidListing &&
    (nameSort || priceSort) &&
    listing.availability
  ) {
    const balances = await db.stockBalanceSource.groupBy({
      by: ["variantId", "inventoryUnitId"],
      where: {
        tenantId: tenant.id,
        storeId: store.id,
        custodyType: "STORE",
        variant: { catalogItem: listWhere },
      },
      _sum: { onHandQuantity: true, reservedQuantity: true },
    })
    const variants = new Map<
      string,
      {
        inventoryUnitId: string
        onHandQuantity: string
        reservedQuantity: string
      }[]
    >()
    for (const balance of balances) {
      const group = variants.get(balance.variantId) ?? []
      group.push({
        inventoryUnitId: balance.inventoryUnitId,
        onHandQuantity: balance._sum.onHandQuantity?.toString() ?? "0",
        reservedQuantity: balance._sum.reservedQuantity?.toString() ?? "0",
      })
      variants.set(balance.variantId, group)
    }
    outVariantIds = [...variants]
      .filter(
        ([, balances]) => publicStockAvailability(balances) === "OUT_OF_STOCK",
      )
      .map(([id]) => id)
  }
  const outWhere = {
    OR: [
      {
        storefrontPolicies: {
          some: { tenantId: tenant.id, storeId: store.id, unavailable: true },
        },
      },
      {
        kind: "PRODUCT",
        offerings: {
          none: { ...offeringWhere, variantId: { notIn: outVariantIds } },
        },
      },
    ],
  } satisfies Prisma.CatalogItemWhereInput
  const orderBy = [{ createdAt: "asc" as const }, { id: "asc" as const }]
  const take = limit + 1
  // One ordered ID read, then the exact Prisma predicate re-reads that page.
  const readBuckets = async (
    where: Prisma.CatalogItemWhereInput,
    terms: string[],
    cursorId: string | null,
    only?: "a" | "o",
  ) => {
    const page = await db.$queryRaw<{ id: string; out: boolean }[]>(
      publicBucketOrderedIdsSql({
        tenantId: tenant.id,
        storeId: store.id,
        platformListed: projection.platformListed,
        category,
        subcategory,
        terms,
        only,
        after: cursorId,
        take,
      }),
    )
    const ids = page.slice(0, limit).map((row) => row.id)
    const found = await readPageByIds(where, ids)
    const rowsById = new Map(found.map((row) => [row.id, row]))
    const pageItems = ids.flatMap((id) => {
      const row = rowsById.get(id)
      const item = row ? projectItem(row) : null
      return item && (!only || bucketOf(item) === only) ? [item] : []
    })
    return { pageItems, more: page.length > limit }
  }
  // A full page of items is ~45 KB. Over a remote database link one response
  // that size is bound by a single connection's congestion window (slow start
  // after idle, or loss); two halves on two connections arrive in about half
  // the round trips. Rows are keyed by ID afterwards, so the page is unchanged.
  const readPageByIds = async (
    where: Prisma.CatalogItemWhereInput,
    ids: string[],
  ) => {
    if (!ids.length) return []
    const count = Math.ceil(ids.length / PAGE_READ_CHUNK)
    const size = Math.ceil(ids.length / count)
    const parts = Array.from({ length: count }, (_, index) =>
      ids.slice(index * size, (index + 1) * size),
    )
    const reads = await Promise.all(
      parts.map((part) =>
        db.catalogItem.findMany({
          where: { AND: [where, { id: { in: part } }] },
          select,
        }),
      ),
    )
    return reads.flat()
  }
  const cursorRow = (where: Prisma.CatalogItemWhereInput, id: string) =>
    db.catalogItem.findFirst({ where: { AND: [where, { id }] }, select })
  const bucketOf = (item: { availability: string | null }) =>
    item.availability === "OUT_OF_STOCK" ? ("o" as const) : ("a" as const)
  const binding = publicListingBinding({
    storeId: store.id,
    category,
    subcategory,
    listing,
  })
  let items: ReturnType<typeof projectItem>[]
  let cappedItems: ReturnType<typeof projectItem>[] = []
  let hasHiddenItems = false
  let nextCursor: string | null = null
  if (
    projection.catalog === "none" ||
    (projection.catalog === "detail" && paidListing)
  ) {
    items = []
  } else if (projection.catalog === "detail") {
    // Check only cap membership before the exact item read; never project an unrelated page.
    const capped = await db.catalogItem.findMany({
      where: eligibleWhere,
      orderBy,
      take: limit,
      select: { id: true },
    })
    const requested =
      validId(options.item) && capped.some((entry) => entry.id === options.item)
        ? await cursorRow(eligibleWhere, options.item)
        : null
    cappedItems = requested ? [projectItem(requested)] : []
    items = []
  } else if (!paidListing) {
    // The included plan keeps the first N eligible entries; search/filter/sort only
    // narrow or reorder those, so they can never reveal an entry beyond the cap.
    const rows = await db.catalogItem.findMany({
      where: baseWhere,
      orderBy,
      take,
      select,
    })
    hasHiddenItems = rows.length > limit
    cappedItems = rows.slice(0, limit).map(projectItem)
    const categoryLabels = new Map(
      rows.slice(0, limit).map((row) => [row.id, row.category]),
    )
    items = applyCappedListing(
      [...cappedItems],
      listing,
      store.currencyCode,
      (item) => categoryLabels.get(item.id),
    )
  } else if (!listing.advanced) {
    // Unchanged default listing with legacy `(a:|o:)?ID` bucket cursors.
    const cursorId = after ? after.replace(/^[ao]:/, "") : null
    if (cursorId !== null && !validId(cursorId)) return null
    // The cursor row is validated alongside the page it continues.
    const [cursorItem, page] = await Promise.all([
      cursorId ? cursorRow(baseWhere, cursorId) : null,
      readBuckets(baseWhere, [], cursorId),
    ])
    if (after) {
      if (!cursorItem) return null
      const outPage = projectItem(cursorItem).availability === "OUT_OF_STOCK"
      if (
        (after.startsWith("o:") && !outPage) ||
        (after.startsWith("a:") && outPage)
      )
        return null
    }
    items = page.pageItems
    const last = items.at(-1)
    nextCursor = page.more && last ? `${bucketOf(last)}:${last.id}` : null
  } else {
    // Advanced listing accepts only `s:` cursors bound to this exact query state.
    const cursor = after
      ? decodePublicListingCursor(after, binding, listing.sort)
      : null
    if (after && !cursor) return null
    const only =
      listing.availability === "out_of_stock"
        ? ("o" as const)
        : listing.availability === "available"
          ? ("a" as const)
          : undefined
    if (!listing.sort) {
      const cursorId = cursor?.m === "d" ? cursor.id : null
      if (cursor?.m === "d" && only && only !== cursor.b) return null
      const [row, page] = await Promise.all([
        cursorId ? cursorRow(listWhere, cursorId) : null,
        readBuckets(listWhere, listing.terms, cursorId, only),
      ])
      if (
        cursor?.m === "d" &&
        (!row || bucketOf(projectItem(row)) !== cursor.b)
      )
        return null
      items = page.pageItems
      const last = items.at(-1)
      nextCursor =
        page.more && last
          ? encodePublicListingCursor(binding, {
              m: "d",
              b: bucketOf(last),
              id: last.id,
            })
          : null
    } else {
      const noOutStock = only === "o" && !outVariantIds.length
      const filteredWhere: Prisma.CatalogItemWhereInput = {
        AND: [
          listWhere,
          ...(only === "o" ? [outWhere] : []),
          ...(only === "a" && outVariantIds.length ? [{ NOT: outWhere }] : []),
        ],
      }
      const direction = listing.sort.endsWith("_asc") ? "asc" : "desc"
      if (nameSort) {
        if (cursor && !(await cursorRow(filteredWhere, cursor.id))) return null
        const rows = noOutStock
          ? []
          : await db.catalogItem.findMany({
              where: filteredWhere,
              orderBy: [{ name: direction }, { id: "asc" }],
              take,
              ...(cursor ? { cursor: { id: cursor.id }, skip: 1 } : {}),
              select,
            })
        items = rows.slice(0, limit).map(projectItem)
        const last = items.at(-1)
        nextCursor =
          rows.length > limit && last
            ? encodePublicListingCursor(binding, { m: "n", id: last.id })
            : null
      } else {
        // The database orders computed prices; the exact Prisma predicate re-reads the page.
        const page = noOutStock
          ? []
          : await db.$queryRaw<{ id: string; price: number | null }[]>(
              publicPriceSortedIdsSql({
                tenantId: tenant.id,
                storeId: store.id,
                platformListed: projection.platformListed,
                currencyCode: store.currencyCode,
                category,
                subcategory,
                terms: listing.terms,
                availability: listing.availability,
                outVariantIds,
                direction,
                after: cursor?.m === "p" ? cursor : null,
                take,
              }),
            )
        const ids = page.slice(0, limit).map((row) => row.id)
        const found = await readPageByIds(filteredWhere, ids)
        const rowsById = new Map(found.map((row) => [row.id, row]))
        items = ids.flatMap((id) => {
          const row = rowsById.get(id)
          return row ? [projectItem(row)] : []
        })
        const last = page[limit - 1]
        nextCursor =
          page.length > limit && last
            ? encodePublicListingCursor(binding, {
                m: "p",
                p: last.price === null ? null : Number(last.price),
                id: last.id,
              })
            : null
      }
    }
  }
  // Deep links ignore listing filters but never reach beyond the public cap.
  const requestedItem =
    projection.catalog !== "none" && validId(options.item) ? options.item : null
  let highlightedItem =
    (paidListing ? items : cappedItems).find(
      (item) => item.id === requestedItem,
    ) ?? null
  if (paidListing && requestedItem && !highlightedItem) {
    const row = await cursorRow(eligibleWhere, requestedItem)
    highlightedItem = row ? projectItem(row) : null
  }
  // Root → subcategory navigation lists only groups holding a currently public item.
  const categories = (await categoriesRead) ?? []
  // Advanced messaging (store conversations) stays a Growth/Pro feature.
  const messagesEnabled =
    !isQaPreview && planHasFeature(plan, "customerMessages")
  // The WhatsApp enquiry link is part of storefront requests, on every plan.
  const enquiriesEnabled = !isQaPreview && planAllowsStorefrontRequests(plan)
  const serviceItems = [
    ...items,
    ...(highlightedItem ? [highlightedItem] : []),
  ].some((item) => item.kind === "SERVICE")
  const serviceRequestEntry =
    serviceItems && serviceRequestEntryRead
      ? await serviceRequestEntryRead
      : null
  return {
    ...(serviceRequestEntry ? { serviceRequestEntry } : {}),
    name: tenant.name,
    timezone: tenant.timezone,
    logo:
      tenant.activeLogo?.state === "ACTIVE"
        ? publicBusinessLogo(tenant.activeLogo)
        : null,
    category,
    subcategory,
    categories: categories.map((category) => ({
      id: category.id,
      name: category.label,
      subcategories: category.children.map((child) => ({
        id: child.id,
        name: child.label,
      })),
    })),
    highlightedItem,
    slug: tenant.slug,
    isQaPreview,
    description: store.description,
    currencyCode: store.currencyCode,
    planId,
    storefrontItems: plan.limits.storefrontItems,
    customerMessages: messagesEnabled,
    chatToken: null,
    whatsAppPhone: publicStorefrontWhatsAppPhone({
      supportPhone: store.supportPhone,
      countryCode: store.countryCode,
      messagesEnabled: enquiriesEnabled,
      isQaPreview,
    }),
    ...(listing.advanced ? { query: listing.query } : {}),
    hasHiddenItems,
    nextCursor,
    items,
    /**
     * Customer-initiated order and service requests use the storefrontRequests
     * entitlement (every plan that can publish a store, Free included). QA data
     * accepts requests only under local QA preview.
     */
    customerRequestsAllowed:
      planAllowsStorefrontRequests(plan) && (!isQaPreview || localQaPreview),
    hasBusinessContact: Boolean(store.supportPhone?.trim()),
  }
}

/** Gate only new conversations; existing customer histories remain readable. */
export async function assertStorefrontCustomerMessages(
  db: DbClient,
  tenantId: string,
) {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: {
      metadata: true,
      isActive: true,
      subscription: {
        select: {
          plan: { select: { key: true } },
          provider: true,
          status: true,
          currentPeriodEndsAt: true,
          billingSubscriptionId: true,
        },
      },
    },
  })
  const ownerPlanId = await getRetailOpsOwnerPlanId(db, tenantId)
  const planId = resolveRetailOpsPlanId({
    metadata: tenant?.metadata,
    subscription: tenant?.subscription,
    ownerPlanId,
  })
  const plan = findRetailOpsPlan(planId)
  if (
    !tenant?.isActive ||
    !plan ||
    !planHasFeature(plan, "customerMessages") ||
    (!ownerPlanId &&
      tenant.subscription &&
      (projectDurableStoreAccess(tenant.subscription) === false ||
        projectDurableReviewerAccess(tenant.subscription) === false))
  )
    throw new Error(
      `Upgrade from ${plan?.name ?? "Starter"} to Growth or Pro to receive customer messages.`,
    )
}

/** Owner preview shares public eligibility, but can also preview a private QA Store. */
export async function getOwnerStorefrontPreview(
  db: DbClient,
  input: { tenantId: string; storeId: string },
) {
  return db.catalogItem.findMany({
    where: {
      ...saleEligibleCatalogItem,
      tenantId: input.tenantId,
      status: "ACTIVE",
      archivedAt: null,
      offerings: {
        some: {
          tenantId: input.tenantId,
          status: "ACTIVE",
          archivedAt: null,
          variant: { status: "ACTIVE", archivedAt: null },
          storeAvailability: {
            some: { storeId: input.storeId, isAvailable: true },
          },
        },
      },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 3,
    select: { id: true, name: true },
  })
}
