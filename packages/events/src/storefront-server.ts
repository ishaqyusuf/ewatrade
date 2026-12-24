import { createHmac } from "node:crypto"
import { attributedBatchSchema } from "./attributed-contract"
import { isStorefrontPublicRoute, safeBatch } from "./policy"
import { readBatchBody } from "./read-batch-body"
import {
  storefrontBusinessGroupKey,
  storefrontProject,
  storefrontVisitorKey,
} from "./storefront-identity"

export { storefrontProject }

export const storefrontBaseEvents = new Set([
  "site_visit",
  "page_view",
  "storefront_item_viewed",
  "storefront_whatsapp_clicked",
  "storefront_request_started",
  "storefront_request_submitted",
  "storefront_link_shared",
  "storefront_backlink_clicked",
])

export const storefrontCommerceEvents = new Set([
  "storefront_cart_opened",
  "storefront_cart_item_added",
  "storefront_cart_quantity_changed",
  "storefront_cart_item_removed",
  "storefront_cart_cleared",
  "storefront_checkout_started",
  "storefront_checkout_failed",
  "storefront_order_request_submitted",
])

export const storefrontEvents = new Set([
  ...storefrontBaseEvents,
  ...storefrontCommerceEvents,
])

const checkoutFailureCodes = new Set([
  "validation",
  "unavailable",
  "price_changed",
  "stock",
  "rejected",
])

export type StorefrontAnalyticsMerchant = { tenantId: string; name: string }
type Environment = {
  NODE_ENV?: string
  APP_ENV?: string
  VERCEL?: string
  VERCEL_ENV?: string
  NEXT_PUBLIC_LOGLY_STOREFRONT_ENABLED?: string
  LOGLY_STOREFRONT_ENABLED?: string
  LOGLY_STOREFRONT_COMMERCE_EVENTS_ENABLED?: string
  LOGLY_STOREFRONT_PROJECT_KEY?: string
  LOGLY_COLLECTOR_URL?: string
  LOGLY_STOREFRONT_IDENTITY_SECRET?: string
}

/** Local/Preview must never reach the collector, even with inherited credentials. */
export function storefrontCollectionEnabled(env: Environment) {
  return (
    env.NODE_ENV === "production" &&
    env.APP_ENV === "production" &&
    env.VERCEL === "1" &&
    env.VERCEL_ENV === "production" &&
    env.LOGLY_STOREFRONT_ENABLED === "true" &&
    env.NEXT_PUBLIC_LOGLY_STOREFRONT_ENABLED === "true" &&
    Boolean(
      env.LOGLY_STOREFRONT_PROJECT_KEY &&
        env.LOGLY_COLLECTOR_URL &&
        env.LOGLY_STOREFRONT_IDENTITY_SECRET &&
        env.LOGLY_STOREFRONT_IDENTITY_SECRET.length >= 32,
    )
  )
}

/** Independent kill switch for the 8 shopping/cart action events. */
export function storefrontCommerceEventsEnabled(env: Environment) {
  return (
    storefrontCollectionEnabled(env) &&
    env.LOGLY_STOREFRONT_COMMERCE_EVENTS_ENABLED === "true"
  )
}

function boundedItemCount(value: unknown): number | undefined {
  if (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 20
  ) {
    return value
  }
  return undefined
}

export function storefrontEventProperties(input: {
  name: string
  properties?: Record<string, unknown>
}) {
  const properties = input.properties ?? {}
  const itemCount = storefrontCommerceEvents.has(input.name)
    ? boundedItemCount(properties.item_count)
    : undefined
  return {
    surface: "storefront",
    ...(properties.category === "PRODUCT" || properties.category === "SERVICE"
      ? { category: properties.category }
      : {}),
    ...(input.name === "storefront_link_shared" &&
    (properties.status === "shared" || properties.status === "copied")
      ? { status: properties.status }
      : {}),
    ...(input.name === "storefront_checkout_failed" &&
    typeof properties.status === "string" &&
    checkoutFailureCodes.has(properties.status)
      ? { status: properties.status }
      : {}),
    ...(input.name === "storefront_cart_quantity_changed" &&
    (properties.action === "increase" || properties.action === "decrease")
      ? { action: properties.action }
      : {}),
    ...(itemCount !== undefined ? { item_count: itemCount } : {}),
    ...(input.name === "storefront_request_submitted" ||
    input.name === "storefront_order_request_submitted"
      ? { success: true }
      : {}),
  }
}

/** resolveMerchant must recheck verified Host, live release/plan and QA session policy. */
export function createStorefrontAnalyticsHandlers(options: {
  resolveMerchant: (
    request: Request,
  ) => Promise<StorefrontAnalyticsMerchant | null>
  environment?: () => Environment
  send?: (url: string, init: RequestInit) => Promise<Response>
}) {
  const environment = options.environment ?? (() => process.env)
  const headers = { "Cache-Control": "private, no-store" }
  const resolve = async (request: Request) => {
    if (!storefrontCollectionEnabled(environment())) return null
    return options.resolveMerchant(request)
  }
  return {
    async GET(request: Request) {
      return Response.json(
        { enabled: Boolean(await resolve(request)) },
        { headers },
      )
    },
    async POST(request: Request) {
      const env = environment()
      if (!storefrontCollectionEnabled(env))
        return new Response(null, { status: 204, headers })
      if (
        request.headers.get("dnt") === "1" ||
        request.headers.get("sec-gpc") === "1"
      )
        return new Response(null, { status: 204, headers })
      const host = request.headers.get("host")
      const origin = request.headers.get("origin")
      if (
        !host ||
        !origin ||
        origin !== `https://${host}` ||
        !URL.canParse(origin) ||
        new URL(origin).host !== host
      )
        return Response.json(
          { error: "Origin not allowed" },
          { status: 403, headers },
        )
      const merchant = await resolve(request)
      if (!merchant) return new Response(null, { status: 204, headers })
      const input = await readBatchBody(request)
      if (!input.ok)
        return Response.json(
          { error: "Invalid batch" },
          { status: input.status, headers },
        )
      const parsed = attributedBatchSchema.safeParse(input.body)
      if (!parsed.success)
        return Response.json(
          { error: "Invalid batch" },
          { status: 400, headers },
        )
      const commerceAllowed = storefrontCommerceEventsEnabled(env)
      const secret = env.LOGLY_STOREFRONT_IDENTITY_SECRET ?? ""
      // Reject private/tokenized routes before safeBatch normalizes segments.
      const eligibleRaw = {
        ...parsed.data,
        events: parsed.data.events.filter((event) => {
          if (!isStorefrontPublicRoute(event.route)) return false
          if (storefrontBaseEvents.has(event.name)) return true
          return commerceAllowed && storefrontCommerceEvents.has(event.name)
        }),
      }
      const batch = safeBatch(eligibleRaw, storefrontProject)
      // Deduplicate by eventId within the batch.
      const seenEventIds = new Set<string>()
      batch.events = batch.events
        .filter((event) => {
          if (!storefrontEvents.has(event.name)) return false
          if (!isStorefrontPublicRoute(event.route)) return false
          if (seenEventIds.has(event.eventId)) return false
          seenEventIds.add(event.eventId)
          return true
        })
        .map((event) => ({
          ...event,
          ...(event.visitorId
            ? {
                visitorId: storefrontVisitorKey(
                  secret,
                  merchant.tenantId,
                  event.visitorId,
                ),
              }
            : {}),
          groups: {
            business: {
              key: storefrontBusinessGroupKey(secret, merchant.tenantId),
              properties: { name: merchant.name.slice(0, 120) },
            },
          },
          properties: {
            ...storefrontEventProperties(event),
            audience: "anonymous",
          },
        }))
      if (!batch.events.length)
        return Response.json({ accepted: 0 }, { status: 202, headers })
      try {
        const body = JSON.stringify(batch)
        const key = env.LOGLY_STOREFRONT_PROJECT_KEY ?? ""
        const response = await (options.send ?? fetch)(
          `${(env.LOGLY_COLLECTOR_URL ?? "").replace(/\/$/, "")}/v1/events`,
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${key}`,
              "x-logly-signature": createHmac("sha256", key)
                .update(body)
                .digest("hex"),
            },
            redirect: "error",
            body,
            signal: AbortSignal.timeout(4000),
          },
        )
        if (!response.ok) return new Response(null, { status: 502, headers })
        return new Response(response.body, {
          status: response.status,
          headers: { ...headers, "content-type": "application/json" },
        })
      } catch {
        return Response.json(
          { error: "Analytics unavailable" },
          { status: 502, headers },
        )
      }
    },
  }
}

export { readBatchBody }
