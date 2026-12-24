import { beforeEach, expect, test } from "bun:test"
import { storefrontBusinessGroupKey } from "./storefront-identity"
import {
  clearStorefrontSummaryCache,
  fetchStorefrontTrafficSummary,
} from "./storefront-reporting"

const baseEnv = {
  LOGLY_STOREFRONT_REPORTING_ENABLED: "true",
  LOGLY_COLLECTOR_URL: "https://collector.example",
  LOGLY_STOREFRONT_READ_KEY: "read-secret-key",
  LOGLY_STOREFRONT_IDENTITY_SECRET:
    "fixture-only-secret-at-least-32-characters",
}

const baseInput = {
  tenantId: "tenant-alpha",
  hasPublishedStorefront: true,
  isQaTenant: false,
  from: new Date("2026-12-23T00:00:00.000Z"),
  before: new Date("2026-12-23T16:00:00.000Z"),
  previousFrom: new Date("2026-12-22T00:00:00.000Z"),
  previousBefore: new Date("2026-12-22T16:00:00.000Z"),
  timeZone: "Africa/Lagos",
  granularity: "hour" as const,
}

beforeEach(() => {
  clearStorefrontSummaryCache()
})

test("returns not_configured, no_storefront, or collection_disabled without calling Logly", async () => {
  let calls = 0
  const fetchImpl = async () => {
    calls++
    return Response.json({})
  }
  expect(
    await fetchStorefrontTrafficSummary({
      ...baseInput,
      hasPublishedStorefront: false,
      environment: () => baseEnv,
      fetchImpl,
    }),
  ).toEqual({ status: "no_storefront" })

  expect(
    await fetchStorefrontTrafficSummary({
      ...baseInput,
      isQaTenant: true,
      environment: () => baseEnv,
      fetchImpl,
    }),
  ).toEqual({ status: "collection_disabled" })

  expect(
    await fetchStorefrontTrafficSummary({
      ...baseInput,
      environment: () => ({ ...baseEnv, LOGLY_STOREFRONT_READ_KEY: "" }),
      fetchImpl,
    }),
  ).toEqual({ status: "not_configured" })

  expect(
    await fetchStorefrontTrafficSummary({
      ...baseInput,
      environment: () => ({
        ...baseEnv,
        LOGLY_STOREFRONT_REPORTING_ENABLED: "false",
      }),
      fetchImpl,
    }),
  ).toEqual({ status: "collection_disabled" })

  expect(calls).toBe(0)
})

test("derives exact ingest-compatible business group key, caches per tenant, and never leaks secrets", async () => {
  const requests: Array<{ url: string; body: Record<string, unknown> }> = []
  const fetchImpl = async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>
    requests.push({ url, body })
    expect(new Headers(init.headers).get("x-logly-project-key")).toBe(
      "read-secret-key",
    )
    const isAlpha =
      body.groupInputKey ===
      storefrontBusinessGroupKey(
        baseEnv.LOGLY_STOREFRONT_IDENTITY_SECRET,
        "tenant-alpha",
      )
    return Response.json({
      requestId: body.requestId,
      project: "ewatrade-storefront",
      visitors: isAlpha ? 42 : 9,
      previousVisitors: isAlpha ? 30 : 4,
      events: {
        page_view: isAlpha ? 100 : 12,
        storefront_cart_item_added: isAlpha ? 15 : 2,
      },
      previousEvents: { page_view: 80 },
      series: [
        {
          bucket: "2026-12-23T09:00:00.000Z",
          visitors: isAlpha ? 42 : 9,
          previousVisitors: isAlpha ? 30 : 4,
          cumulativeVisitors: isAlpha ? 42 : 9,
          previousCumulativeVisitors: isAlpha ? 30 : 4,
          events: { storefront_cart_item_added: isAlpha ? 15 : 2 },
        },
      ],
      lastEventAt: "2026-12-23T15:40:00.000Z",
    })
  }

  const alpha = await fetchStorefrontTrafficSummary({
    ...baseInput,
    environment: () => baseEnv,
    fetchImpl,
  })
  expect(alpha.status).toBe("available")
  if (alpha.status === "available") {
    expect(alpha.totals.visitors).toBe(42)
    expect(alpha.totals.events.cartAdds).toBe(15)
    expect(alpha.series[0]?.cumulativeVisitors).toBe(42)
  }
  expect(JSON.stringify(alpha)).not.toMatch(
    /read-secret-key|fixture-only-secret|grp_|tenant-alpha/,
  )

  // Cache hit for same tenant
  const alphaCached = await fetchStorefrontTrafficSummary({
    ...baseInput,
    environment: () => baseEnv,
    fetchImpl,
  })
  expect(alphaCached).toEqual(alpha)
  expect(requests).toHaveLength(1)

  // Separate tenant never gets alpha's cache
  const beta = await fetchStorefrontTrafficSummary({
    ...baseInput,
    tenantId: "tenant-beta",
    environment: () => baseEnv,
    fetchImpl,
  })
  expect(requests).toHaveLength(2)
  expect(requests[1]?.body.groupInputKey).toBe(
    storefrontBusinessGroupKey(
      baseEnv.LOGLY_STOREFRONT_IDENTITY_SECRET,
      "tenant-beta",
    ),
  )
  expect(beta.status).toBe("available")
  if (beta.status === "available") {
    expect(beta.totals.visitors).toBe(9)
  }
})

test("returns unavailable on upstream error or malformed payload", async () => {
  expect(
    await fetchStorefrontTrafficSummary({
      ...baseInput,
      environment: () => baseEnv,
      fetchImpl: async () => new Response("error", { status: 502 }),
    }),
  ).toEqual({ status: "unavailable", retryable: true })

  expect(
    await fetchStorefrontTrafficSummary({
      ...baseInput,
      environment: () => baseEnv,
      fetchImpl: async () => Response.json({ invalid: true }),
    }),
  ).toEqual({ status: "unavailable", retryable: true })
})

test("fails closed for cross-business responses or non-deduplicated series", async () => {
  for (const mismatch of [true, false]) {
    const result = await fetchStorefrontTrafficSummary({
      ...baseInput,
      environment: () => baseEnv,
      fetchImpl: async (_, init) =>
        Response.json({
          project: "ewatrade-storefront",
          requestId: mismatch
            ? crypto.randomUUID()
            : JSON.parse(String(init.body)).requestId,
          visitors: 1,
          series: mismatch ? [] : [{ bucket: "09", visitors: 1 }],
        }),
    })
    expect(result.status).toBe("unavailable")
  }
})
