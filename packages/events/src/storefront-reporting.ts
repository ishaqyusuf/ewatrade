import { z } from "zod"
import {
  storefrontBusinessGroupKey,
  storefrontProject,
} from "./storefront-identity"

export const STOREFRONT_SUMMARY_MAX_DAYS = 90
const CACHE_TTL_MS = 60_000
const MAX_CACHE_ENTRIES = 500

export type StorefrontReportingEnvironment = {
  LOGLY_COLLECTOR_URL?: string
  LOGLY_STOREFRONT_READ_KEY?: string
  LOGLY_STOREFRONT_IDENTITY_SECRET?: string
  LOGLY_STOREFRONT_REPORTING_ENABLED?: string
  LOGLY_STOREFRONT_ENABLED?: string
  NEXT_PUBLIC_LOGLY_STOREFRONT_ENABLED?: string
}

export type StorefrontTrafficBucket = {
  bucket: string
  visitors: number
  previousVisitors: number
  cumulativeVisitors: number
  previousCumulativeVisitors: number
  cartAdds: number
  cartEdits: number
  cartRemovals: number
  checkoutStarts: number
}

export type StorefrontTrafficCounts = {
  pageViews: number
  itemViews: number
  whatsappClicks: number
  requestStarts: number
  requestSubmissions: number
  linkShares: number
  backlinkClicks: number
  cartOpens: number
  cartAdds: number
  cartEdits: number
  cartRemovals: number
  cartClears: number
  checkoutStarts: number
  checkoutFailures: number
  orderRequestSubmissions: number
}

export type StorefrontTrafficAvailableDto = {
  status: "available" | "empty"
  window: {
    from: string
    before: string
    previousFrom: string
    previousBefore: string
    timeZone: string
    granularity: "hour" | "day"
  }
  totals: {
    visitors: number
    previousVisitors: number
    events: StorefrontTrafficCounts
    previousEvents: StorefrontTrafficCounts
  }
  series: StorefrontTrafficBucket[]
  freshness: {
    fetchedAt: string
    lastEventAt: string | null
    trackingStartedAt: string | null
    sourceMode: string | null
  }
}

export type StorefrontTrafficSummaryResult =
  | StorefrontTrafficAvailableDto
  | { status: "not_configured" }
  | { status: "collection_disabled" }
  | { status: "no_storefront" }
  | { status: "unavailable"; retryable: true }

const countsPayloadSchema = z
  .record(z.string(), z.number().int().nonnegative())
  .default({})

const bucketPayloadSchema = z.object({
  bucket: z.string().min(1).max(64),
  visitors: z.number().int().nonnegative().default(0),
  previousVisitors: z.number().int().nonnegative().default(0),
  cumulativeVisitors: z.number().int().nonnegative(),
  previousCumulativeVisitors: z.number().int().nonnegative(),
  events: countsPayloadSchema.optional(),
})

const upstreamGroupSummarySchema = z.object({
  project: z.literal(storefrontProject),
  requestId: z.string().uuid(),
  visitors: z.number().int().nonnegative(),
  previousVisitors: z.number().int().nonnegative().default(0),
  events: countsPayloadSchema,
  previousEvents: countsPayloadSchema,
  series: z.array(bucketPayloadSchema).max(120).default([]),
  lastEventAt: z.string().datetime().nullable().optional(),
  trackingStartedAt: z.string().datetime().nullable().optional(),
  sourceMode: z.string().max(64).nullable().optional(),
})

function mapCounts(raw: Record<string, number>): StorefrontTrafficCounts {
  const n = (key: string) => {
    const value = raw[key]
    return typeof value === "number" && Number.isInteger(value) && value >= 0
      ? value
      : 0
  }
  return {
    pageViews: n("page_view"),
    itemViews: n("storefront_item_viewed"),
    whatsappClicks: n("storefront_whatsapp_clicked"),
    requestStarts: n("storefront_request_started"),
    requestSubmissions: n("storefront_request_submitted"),
    linkShares: n("storefront_link_shared"),
    backlinkClicks: n("storefront_backlink_clicked"),
    cartOpens: n("storefront_cart_opened"),
    cartAdds: n("storefront_cart_item_added"),
    cartEdits: n("storefront_cart_quantity_changed"),
    cartRemovals: n("storefront_cart_item_removed"),
    cartClears: n("storefront_cart_cleared"),
    checkoutStarts: n("storefront_checkout_started"),
    checkoutFailures: n("storefront_checkout_failed"),
    orderRequestSubmissions: n("storefront_order_request_submitted"),
  }
}

function hasAnyTraffic(
  visitors: number,
  events: StorefrontTrafficCounts,
): boolean {
  if (visitors > 0) return true
  return Object.values(events).some((count) => count > 0)
}

type CacheEntry = {
  expiresAt: number
  value: StorefrontTrafficAvailableDto
}

const summaryCache = new Map<string, CacheEntry>()

export function clearStorefrontSummaryCache() {
  summaryCache.clear()
}

function readCache(
  key: string,
  now: number,
): StorefrontTrafficAvailableDto | null {
  const entry = summaryCache.get(key)
  if (!entry) return null
  if (entry.expiresAt <= now) {
    summaryCache.delete(key)
    return null
  }
  return entry.value
}

function writeCache(
  key: string,
  value: StorefrontTrafficAvailableDto,
  now: number,
) {
  if (summaryCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = summaryCache.keys().next().value
    if (oldest) summaryCache.delete(oldest)
  }
  summaryCache.set(key, { expiresAt: now + CACHE_TTL_MS, value })
}

export function storefrontReportingConfigured(
  env: StorefrontReportingEnvironment,
): boolean {
  return Boolean(
    env.LOGLY_COLLECTOR_URL?.trim() &&
      env.LOGLY_STOREFRONT_READ_KEY?.trim() &&
      env.LOGLY_STOREFRONT_IDENTITY_SECRET &&
      env.LOGLY_STOREFRONT_IDENTITY_SECRET.length >= 32,
  )
}

export async function fetchStorefrontTrafficSummary(input: {
  tenantId: string
  hasPublishedStorefront: boolean
  isQaTenant: boolean
  from: Date
  before: Date
  previousFrom: Date
  previousBefore: Date
  timeZone: string
  granularity: "hour" | "day"
  bypassCache?: boolean
  environment?: () => StorefrontReportingEnvironment
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>
  now?: () => Date
}): Promise<StorefrontTrafficSummaryResult> {
  const env: StorefrontReportingEnvironment = (
    input.environment ?? (() => process.env as StorefrontReportingEnvironment)
  )()
  if (!input.hasPublishedStorefront) {
    return { status: "no_storefront" }
  }
  if (input.isQaTenant || env.LOGLY_STOREFRONT_REPORTING_ENABLED !== "true") {
    return { status: "collection_disabled" }
  }
  if (!storefrontReportingConfigured(env)) {
    return { status: "not_configured" }
  }
  const nowDate = (input.now ?? (() => new Date()))()
  const nowMs = nowDate.getTime()
  const fromIso = input.from.toISOString()
  const beforeIso = input.before.toISOString()
  const prevFromIso = input.previousFrom.toISOString()
  const prevBeforeIso = input.previousBefore.toISOString()
  const groupInputKey = storefrontBusinessGroupKey(
    env.LOGLY_STOREFRONT_IDENTITY_SECRET ?? "",
    input.tenantId,
  )
  const cacheKey = `${storefrontProject}:${groupInputKey}:${prevFromIso}:${prevBeforeIso}:v1:${input.timeZone}:${input.granularity}:${fromIso}:${beforeIso}`

  if (!input.bypassCache) {
    const cached = readCache(cacheKey, nowMs)
    if (cached) return cached
  }

  const requestId = crypto.randomUUID()
  const baseUrl = (env.LOGLY_COLLECTOR_URL ?? "").replace(/\/$/, "")

  try {
    const response = await (input.fetchImpl ?? fetch)(
      `${baseUrl}/v1/dashboard/group-summary`,
      {
        method: "POST",
        redirect: "error",
        headers: {
          "content-type": "application/json",
          "x-logly-project-key": env.LOGLY_STOREFRONT_READ_KEY ?? "",
        },
        body: JSON.stringify({
          project: storefrontProject,
          groupType: "business",
          groupInputKey,
          requestId,
          start: fromIso,
          before: beforeIso,
          previousStart: prevFromIso,
          previousBefore: prevBeforeIso,
          timezone: input.timeZone,
          granularity: input.granularity,
        }),
        signal: AbortSignal.timeout(5000),
      },
    )
    if (!response.ok) {
      return { status: "unavailable", retryable: true }
    }
    const rawJson: unknown = await response.json()
    const parsed = upstreamGroupSummarySchema.safeParse(rawJson)
    if (!parsed.success || parsed.data.requestId !== requestId) {
      return { status: "unavailable", retryable: true }
    }
    const data = parsed.data
    const events = mapCounts(data.events)
    const previousEvents = mapCounts(data.previousEvents)
    // Per-bucket uniques overlap. Only the collector can deduplicate across time.
    const series: StorefrontTrafficBucket[] = data.series.map((entry) => {
      const bucketEvents = entry.events ?? {}
      return {
        bucket: entry.bucket,
        visitors: entry.visitors,
        previousVisitors: entry.previousVisitors,
        cumulativeVisitors: entry.cumulativeVisitors,
        previousCumulativeVisitors: entry.previousCumulativeVisitors,
        cartAdds: bucketEvents.storefront_cart_item_added ?? 0,
        cartEdits: bucketEvents.storefront_cart_quantity_changed ?? 0,
        cartRemovals: bucketEvents.storefront_cart_item_removed ?? 0,
        checkoutStarts: bucketEvents.storefront_checkout_started ?? 0,
      }
    })
    const dto: StorefrontTrafficAvailableDto = {
      status: hasAnyTraffic(data.visitors, events) ? "available" : "empty",
      window: {
        from: fromIso,
        before: beforeIso,
        previousFrom: prevFromIso,
        previousBefore: prevBeforeIso,
        timeZone: input.timeZone,
        granularity: input.granularity,
      },
      totals: {
        visitors: data.visitors,
        previousVisitors: data.previousVisitors,
        events,
        previousEvents,
      },
      series,
      freshness: {
        fetchedAt: nowDate.toISOString(),
        lastEventAt: data.lastEventAt ?? null,
        trackingStartedAt: data.trackingStartedAt ?? null,
        sourceMode: data.sourceMode ?? null,
      },
    }
    writeCache(cacheKey, dto, nowMs)
    return dto
  } catch {
    return { status: "unavailable", retryable: true }
  }
}
