import { afterAll, beforeAll, expect, test } from "bun:test"
import {
  resolveStorefrontCustomerScope,
  storefrontCustomerScopeFromContext,
} from "./storefront-customer-scope"
import { getStorefrontCustomerSession } from "./storefront-customers"
import {
  loadStorefrontContextForHost,
  loadStorefrontResourcesForContext,
} from "./storefront-factory-loader"
import { siteContentHash } from "./storefront-sites"
import type { DbClient } from "./types"

// Hosts below are platform subdomains of ewatrade.com; a workspace .env (for
// example NEXT_PUBLIC_PLATFORM_DOMAIN=localhost) would make them custom domains.
const previousPlatformDomain = process.env.NEXT_PUBLIC_PLATFORM_DOMAIN
beforeAll(() => {
  process.env.NEXT_PUBLIC_PLATFORM_DOMAIN = "ewatrade.com"
})
afterAll(() => {
  if (previousPlatformDomain === undefined)
    Reflect.deleteProperty(process.env, "NEXT_PUBLIC_PLATFORM_DOMAIN")
  else process.env.NEXT_PUBLIC_PLATFORM_DOMAIN = previousPlatformDomain
})

function repository(plan: "free" | "starter" | "growth" = "starter") {
  const reads: string[] = []
  const composition = {
    schemaVersion: 1,
    template: { key: "commerce-studio", version: "1.0.0" },
    theme: {
      font: "system",
      accent: "#171717",
      background: "#ffffff",
      radius: "small",
    },
    pages: [{ key: "home", sections: [] }],
  }
  const tenant = {
    id: "tenant-a",
    name: "Merchant",
    slug: "merchant",
    timezone: "Africa/Lagos",
    dataClassification: "LIVE",
    metadata: { retailOpsPlanId: plan },
    subscription: {
      plan: { key: plan },
      provider: "MANUAL",
      status: "ACTIVE",
      billingSubscriptionId: null,
      currentPeriodEndsAt: null,
    },
    stores: [
      {
        id: "store-a",
        description: null,
        currencyCode: "NGN",
        countryCode: "NG",
        supportPhone: null,
      },
    ],
  }
  const site = {
    id: "site-a",
    tenantId: tenant.id,
    storeId: "store-a",
    status: "PUBLISHED",
    tenant,
    store: { ...tenant.stores[0], status: "ACTIVE", tenantId: tenant.id },
    activeRelease: {
      id: "release-a",
      tenantId: tenant.id,
      storeId: "store-a",
      siteId: "site-a",
      composition,
      contentHash: siteContentHash(composition),
      templateKey: "commerce-studio",
      templateVersion: "1.0.0",
      runtimeVersion: 1,
    },
  }
  const sites = [site]
  const siteQueries: unknown[] = []
  const db = {
    tenant: {
      findFirst: async () => {
        reads.push("tenant")
        return tenant
      },
    },
    site: {
      findMany: async (query: unknown) => {
        reads.push("site")
        siteQueries.push(query)
        return sites
      },
    },
    store: {
      findFirst: async () => {
        reads.push("store")
        return { countryCode: "NG" }
      },
    },
    catalogItem: {
      findMany: async () => {
        reads.push("catalog")
        return []
      },
    },
    catalogCategory: {
      findMany: async () => {
        reads.push("categories")
        return []
      },
    },
    stockBalanceSource: {
      groupBy: async () => {
        reads.push("stock")
        return []
      },
    },
  } as unknown as DbClient
  return { db, reads, site, sites, siteQueries }
}

test("customer scope resolves the real published repository path without a catalog read", async () => {
  const { db, reads } = repository()
  const scope = await resolveStorefrontCustomerScope(
    db,
    "merchant.ewatrade.com",
  )
  expect(scope).toMatchObject({
    tenantId: "tenant-a",
    storeId: "store-a",
    businessName: "Merchant",
  })
  expect(
    reads.filter((read) => ["catalog", "categories", "stock"].includes(read)),
  ).toEqual([])
})

test("shell projections reuse authority without listing, categories or stock for both plans", async () => {
  for (const plan of ["starter", "growth"] as const) {
    const { db, reads } = repository(plan)
    const context = await loadStorefrontContextForHost(
      db,
      "merchant.ewatrade.com",
    )
    expect(context).not.toBeNull()
    if (!context) throw new Error("Expected a current publication")
    const authorityReads = [...reads]
    for (let page = 0; page < 2; page++) {
      const result = await loadStorefrontResourcesForContext(
        db,
        context,
        undefined,
        {},
        { catalog: "none" },
      )
      expect(result?.storefront).toMatchObject({
        name: "Merchant",
        items: [],
        categories: [],
        highlightedItem: null,
      })
    }
    expect(reads).toEqual(authorityReads)
  }
})

test("paid detail reads one eligible item without a listing, stock aggregation or categories", async () => {
  const { db, reads } = repository("growth")
  Object.assign(db.catalogItem, {
    findFirst: async () => {
      reads.push("detail")
      return {
        id: "item-a",
        name: "Item A",
        kind: "PRODUCT",
        description: null,
        categoryRecord: null,
        illustrations: [],
        offerings: [],
      }
    },
  })
  const context = await loadStorefrontContextForHost(
    db,
    "merchant.ewatrade.com",
  )
  if (!context) throw new Error("Expected a current publication")
  const result = await loadStorefrontResourcesForContext(
    db,
    context,
    undefined,
    { item: "item-a", q: "unrelated" },
    { catalog: "detail" },
  )
  expect(result?.storefront.highlightedItem?.id).toBe("item-a")
  expect(result?.storefront.items).toEqual([])
  expect(
    reads.filter((read) =>
      ["catalog", "categories", "stock", "detail"].includes(read),
    ),
  ).toEqual(["detail"])
})

test("capped detail checks bounded ID membership and cannot reveal an over-cap item", async () => {
  const { db, reads } = repository("free")
  const selections: unknown[] = []
  Object.assign(db.catalogItem, {
    findMany: async (query: unknown) => {
      selections.push(query)
      return Array.from({ length: 10 }, (_, index) => ({ id: `item-${index}` }))
    },
    findFirst: async () => {
      reads.push("detail")
      return null
    },
  })
  const context = await loadStorefrontContextForHost(
    db,
    "merchant.ewatrade.com",
  )
  if (!context) throw new Error("Expected a current publication")
  const result = await loadStorefrontResourcesForContext(
    db,
    context,
    undefined,
    { item: "item-10" },
    { catalog: "detail" },
  )
  expect(result?.storefront.highlightedItem).toBeNull()
  expect(selections).toHaveLength(1)
  expect(selections[0]).toMatchObject({ take: 10, select: { id: true } })
  expect(reads).not.toContain("detail")
})

test("lightweight scope still refuses an unpublished or mismatched release", async () => {
  for (const kind of ["unpublished", "foreign", "tampered"] as const) {
    const { db, site, reads } = repository()
    if (kind === "unpublished") site.status = "DRAFT"
    if (kind === "foreign") site.activeRelease.tenantId = "foreign"
    if (kind === "tampered") site.activeRelease.contentHash = "tampered"
    expect(
      await resolveStorefrontCustomerScope(db, "merchant.ewatrade.com"),
    ).toBeNull()
    expect(reads).not.toContain("catalog")
  }
})

test("a valid render session reuses current authority and expired/foreign sessions still fail", async () => {
  const { db, reads } = repository()
  const context = await loadStorefrontContextForHost(
    db,
    "merchant.ewatrade.com",
  )
  const session = {
    id: "session-a",
    tenantId: "tenant-a",
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null,
    lastSeenAt: new Date(),
    customer: {
      id: "customer-a",
      tenantId: "tenant-a",
      emailNormalized: "customer@example.test",
      phoneE164: null,
      displayName: "Customer",
    },
  }
  Object.assign(db, {
    storefrontCustomerSession: { findUnique: async () => session },
  })
  let scopeReads = 0
  const resolve = async () => {
    scopeReads++
    return storefrontCustomerScopeFromContext(context)
  }
  const input = { host: "merchant.ewatrade.com", token: "a".repeat(40) }
  expect(await getStorefrontCustomerSession(db, input, resolve)).toMatchObject({
    tenantId: "tenant-a",
    storeId: "store-a",
  })
  expect(reads).toEqual(["site"])
  expect(scopeReads).toBe(1)
  session.expiresAt = new Date(0)
  expect(await getStorefrontCustomerSession(db, input, resolve)).toBeNull()
  expect(scopeReads).toBe(1)
  session.expiresAt = new Date(Date.now() + 60_000)
  session.tenantId = "foreign"
  session.customer.tenantId = "foreign"
  expect(await getStorefrontCustomerSession(db, input, resolve)).toBeNull()
})

test("the joined authority query is host-scoped and refuses duplicate primaries or a foreign Store", async () => {
  const { db, site, sites, siteQueries } = repository()
  expect(
    await loadStorefrontContextForHost(db, "merchant.ewatrade.com"),
  ).not.toBeNull()
  expect(siteQueries[0]).toMatchObject({
    take: 2,
    where: {
      isPrimary: true,
      tenant: { slug: "merchant", isActive: true, dataClassification: "LIVE" },
    },
  })
  site.store.tenantId = "foreign"
  expect(
    await loadStorefrontContextForHost(db, "merchant.ewatrade.com"),
  ).toBeNull()
  site.store.tenantId = "tenant-a"
  sites.push(site)
  expect(
    await loadStorefrontContextForHost(db, "merchant.ewatrade.com"),
  ).toBeNull()
})
