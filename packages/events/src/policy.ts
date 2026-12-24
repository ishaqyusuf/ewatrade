import type { AnalyticsBatch } from "@ishaqyusuf/logly-core"
import { isEventName, safeEventMetadata } from "./event-metadata"

const routeNames = new Set([
  "",
  "sign-in",
  "login",
  "sign-up",
  "register",
  "overview",
  "dashboard",
  "members",
  "contributions",
  "financing",
  "loans",
  "repayments",
  "settings",
  "reports",
  "notifications",
  "support",
  "pricing",
  "about",
  "contact",
  "features",
  "catalog",
  "orders",
  "inventory",
  "customers",
  "staff",
  "analytics",
  "pos",
  "cart",
  "checkout",
  "stores",
  "chat",
  "r",
  "setup",
  "signup",
  "sales",
  "finance",
  "services",
  "service-request",
  "shop",
  "conversations",
  "prescriptions",
  "onboarding",
])

/** Exact public storefront routes eligible for analytics collection. */
export const STOREFRONT_PUBLIC_ROUTES = [
  "/",
  "/about",
  "/shop",
  "/services",
  "/checkout",
  "/service-request",
] as const

const storefrontPublicRouteSet = new Set<string>(STOREFRONT_PUBLIC_ROUTES)

/**
 * Checks raw pathname before normalization so tokenized children such as
 * `/service-request/<token>` or `/shop/<private>` are rejected instead of
 * collapsing into `/service-request` or `/shop`.
 */
export function isStorefrontPublicRoute(route?: string): boolean {
  if (!route) return false
  const rawPath = route.split(/[?#]/)[0] ?? ""
  const normalized =
    rawPath.length > 1 && rawPath.endsWith("/") ? rawPath.slice(0, -1) : rawPath
  return storefrontPublicRouteSet.has(normalized)
}
export function safeRoute(route?: string) {
  const first = route?.split(/[?#]/)[0]?.split("/").filter(Boolean)[0] ?? ""
  if (!routeNames.has(first)) return "/other"
  const second = route?.split(/[?#]/)[0]?.split("/").filter(Boolean)[1]
  const staticChildren: Record<string, readonly string[]> = {
    settings: [
      "business",
      "stores",
      "staff",
      "billing",
      "receipts",
      "compliance",
      "customer-channels",
      "channels",
      "service-commerce",
      "domains",
      "notifications",
      "privacy",
    ],
    finance: ["reports", "expenses", "purchases", "accounts", "suppliers"],
    services: ["reports", "settings"],
    prescriptions: ["reports", "settings"],
    inventory: ["counts", "transfers", "closeouts", "operations"],
  }
  return second && staticChildren[first]?.includes(second)
    ? `/${first}/${second}`
    : `/${first}`
}

export function safeBatch(
  batch: AnalyticsBatch,
  project: string,
): AnalyticsBatch {
  return {
    sentAt: batch.sentAt,
    sdk: batch.sdk,
    events: batch.events
      .filter((event) => isEventName(event.name))
      .map((event) => ({
        eventId: event.eventId,
        project,
        name: event.name,
        version: 1,
        source: "browser",
        occurredAt: event.occurredAt,
        visitorId: event.visitorId,
        visitKind: event.visitKind,
        route: safeRoute(event.route),
        properties: safeEventMetadata(event.properties),
      })),
  }
}

export function isProductOrigin(
  origin: string,
  rootDomain: string,
  development = false,
) {
  try {
    const url = new URL(origin)
    const hostname = url.hostname
    if (url.origin !== origin) return false
    if (
      url.protocol === "https:" &&
      (hostname === rootDomain || hostname.endsWith(`.${rootDomain}`))
    )
      return true
    return (
      development &&
      ["http:", "https:"].includes(url.protocol) &&
      (hostname === "localhost" ||
        hostname === "127.0.0.1" ||
        hostname.endsWith(".localhost"))
    )
  } catch {
    return false
  }
}

// Apply before serializing live cart lines and again against the published
// snapshot on the server. Omit the whole cart if any line is private.
export function publicCartOfferingIds(
  items: readonly {
    name: string
    category?: { name: string } | null
    options: readonly { id: string; name?: string | null }[]
  }[],
) {
  const allowed = new Set<string>()
  const sensitive =
    /prescription|pharma|controlled|medication|medicine|medical|health|fertility|contracept|pregnan|sexual|adult only|diagnostic|treatment|\brx\b|\bhiv\b/i
  for (const item of items)
    for (const option of item.options) {
      if (
        !item.name?.trim() ||
        sensitive.test([item.category?.name, item.name, option.name].join(" "))
      )
        continue
      allowed.add(option.id)
    }
  return allowed
}
