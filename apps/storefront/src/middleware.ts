import {
  isCustomerChatRequestHost,
  isLocalStorefrontPreviewHost,
  resolveCustomerChatOrigin,
  resolveTenantDomain,
} from "@ewatrade/utils"
import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"

const PLATFORM_DOMAIN =
  process.env.NEXT_PUBLIC_PLATFORM_DOMAIN ?? "ewatrade.com"
const MARKETING_URL =
  process.env.NEXT_PUBLIC_MARKETING_URL ?? "https://ewatrade.com"
const CUSTOMER_CHAT_ORIGIN = resolveCustomerChatOrigin({
  chatUrl: process.env.NEXT_PUBLIC_CHAT_URL ?? process.env.CHAT_URL,
  storefrontUrl:
    process.env.NEXT_PUBLIC_STOREFRONT_URL ?? process.env.STOREFRONT_URL,
})

/**
 * Storefront middleware.
 *
 * Resolves the incoming hostname against the platform domain. If the request
 * resolves to a tenant storefront surface, it sets tenant context headers and
 * proceeds. Any non-storefront hostname (e.g. hitting the storefront app
 * directly with the marketing domain) is redirected to the marketing site.
 */
export function middleware(request: NextRequest) {
  const hostname = request.headers.get("host") ?? ""

  // The mobile Preview alias and the canonical deployment share one chat surface.
  const mobilePreview =
    process.env.APP_ENV === "preview" &&
    process.env.VERCEL_ENV === "preview" &&
    isCustomerChatRequestHost(
      hostname,
      "https://preview-storefront.ewatrade.com",
    )
  if (
    mobilePreview ||
    isCustomerChatRequestHost(hostname, CUSTOMER_CHAT_ORIGIN)
  ) {
    const response = NextResponse.next()
    response.headers.set("x-tenant-surface", "customer-chat")
    response.headers.set("X-Robots-Tag", "noindex, nofollow")
    response.headers.set("Cache-Control", "private, no-store")
    response.headers.set("Referrer-Policy", "no-referrer")
    return response
  }

  const result = resolveTenantDomain(hostname, {
    platformDomain: PLATFORM_DOMAIN,
  })

  // Allow the request if it resolves to a tenant storefront
  if (result.kind === "tenant" && result.surface === "storefront") {
    const response = NextResponse.next()
    if (
      process.env.APP_ENV !== "production" ||
      process.env.VERCEL_ENV === "preview" ||
      !["/", "/about", "/share-image", "/robots.txt", "/sitemap.xml"].includes(
        request.nextUrl.pathname,
      )
    )
      response.headers.set("X-Robots-Tag", "noindex, nofollow")
    // Pre-launch: each render rechecks release, plan and catalog; no stale shared pages.
    response.headers.set("Cache-Control", "private, no-store")
    if (request.nextUrl.pathname === "/service-request") {
      response.headers.set("Referrer-Policy", "no-referrer")
      response.headers.set("X-Robots-Tag", "noindex, nofollow")
    }

    if (result.tenantSlug) {
      response.headers.set("x-tenant-slug", result.tenantSlug)
    }
    response.headers.set("x-tenant-surface", "storefront")
    if (isLocalStorefrontPreviewHost(hostname, process.env)) {
      response.headers.set("Cache-Control", "no-store")
      response.headers.set("X-Robots-Tag", "noindex, nofollow")
    }
    response.headers.set(
      "x-is-custom-domain",
      result.isCustomDomain ? "1" : "0",
    )

    return response
  }

  // In local dev, allow through if localhost to avoid dev friction
  if (result.isLocalhost) {
    const response = NextResponse.next()
    response.headers.set("x-tenant-surface", "storefront")
    return response
  }

  // Redirect marketing & unknown hostnames to the marketing site
  return NextResponse.redirect(new URL(MARKETING_URL))
}

export const config = {
  matcher: [
    /*
     * Match all paths except:
     * - _next/static (static files)
     * - _next/image (image optimisation)
     * - favicon.ico
     * - api routes
     */
    "/((?!_next/static|_next/image|favicon.ico|api).*)",
  ],
}
