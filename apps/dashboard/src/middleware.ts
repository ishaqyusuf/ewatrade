import { isPaymentLoginDestination } from "@/lib/login-navigation"
import {
  DASHBOARD_REQUEST_KIND_HEADER,
  dashboardRequestKind,
} from "@/lib/navigation-request"
import { resolveTenantDomain } from "@ewatrade/utils"
import { isManualPaymentShortCode } from "@ewatrade/utils/manual-payments"
import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"

const PLATFORM_DOMAIN =
  process.env.NEXT_PUBLIC_PLATFORM_DOMAIN ?? "ewatrade.com"
const MARKETING_URL =
  process.env.NEXT_PUBLIC_MARKETING_URL ?? "https://ewatrade.com"
const BETTER_AUTH_SESSION_COOKIE_NAMES = [
  "better-auth.session_token",
  "__Secure-better-auth.session_token",
] as const
const PUBLIC_BRAND_ASSET_PATHS = new Set([
  "/favicon.png",
  "/shop-v3/cal-sans.woff2",
  "/shop-v3/inter-latin.woff2",
  "/shop-v3/inter-regular.ttf",
  "/brand/lagoon-lockup-light.svg",
  "/brand/lagoon-lockup-dark.svg",
  "/brand/lagoon-favicon-light.svg",
  "/brand/lagoon-favicon-dark.svg",
  "/brand/lagoon-apple-touch-icon.png",
  "/brand/ewatrade-logo-precision-rise-v1.svg",
  "/brand/ewatrade-logo-precision-rise-v1-mono.svg",
  "/brand/ewatrade-logo-precision-rise-v1-reverse.svg",
  "/brand/ewatrade-logo-precision-rise-v1.png",
  "/brand/ewatrade-wordmark-precision-rise-v1.svg",
  "/brand/ewatrade-wordmark-precision-rise-v1-mono.svg",
  "/brand/ewatrade-wordmark-precision-rise-v1-reverse.svg",
  "/brand/ewatrade-mark-precision-rise-v1.svg",
  "/brand/ewatrade-mark-precision-rise-v1-mono.svg",
  "/brand/ewatrade-mark-precision-rise-v1-reverse.svg",
  "/brand/ewatrade-mark-precision-rise-v1.png",
])

/**
 * Host of the dedicated public payment-link origin (PAYMENT_LINK_PUBLIC_ORIGIN), only when it is
 * configured as a bare HTTPS origin; anything else fails closed.
 */
function paymentLinkPublicHost() {
  const value = process.env.PAYMENT_LINK_PUBLIC_ORIGIN
  if (!value) return null
  try {
    const url = new URL(value)
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      return null
    return url.host
  } catch {
    return null
  }
}

/**
 * Dashboard middleware.
 *
 * 1. Validates the hostname resolves to the dashboard surface.
 * 2. Enforces authentication: if no Better Auth session cookie is present,
 *    redirects to the dashboard login page.
 * 3. Sets tenant and path context headers for downstream route handlers.
 *
 * Note: Session validity is not checked here; it is a presence-only check.
 * Full session validation happens in server components / route handlers via
 * the auth utilities once they are implemented.
 */
export function middleware(request: NextRequest) {
  const passwordRecovery = ["/forgot-password", "/reset-password"].includes(
    request.nextUrl.pathname,
  )
  const signupChat = request.nextUrl.pathname === "/signup/chat"
  // Lifecycle email preferences: a signed token in the link, no login.
  const emailPreferences = request.nextUrl.pathname === "/email-preferences"
  // Short payment links are public only for an exact short code, never other /p/* paths.
  const shortPaymentCode = /^\/p\/([^/]+)(?:\/image)?\/?$/.exec(
    request.nextUrl.pathname,
  )?.[1]
  const paymentPage =
    /^\/pay\/[^/]+(?:\/image)?\/?$/.test(request.nextUrl.pathname) ||
    (shortPaymentCode !== undefined &&
      isManualPaymentShortCode(shortPaymentCode))
  const paymentLogin =
    request.nextUrl.pathname === "/login" &&
    isPaymentLoginDestination(request.nextUrl.searchParams.get("next"))
  const payoutDraftEntry = request.nextUrl.pathname.startsWith(
    "/open/assistant-payout/",
  )
  const payoutDraftForm =
    request.nextUrl.pathname === "/" &&
    request.nextUrl.searchParams.has("bankDraftId")
  const loginNext =
    request.nextUrl.pathname === "/login"
      ? request.nextUrl.searchParams.get("next")
      : null
  const reviewContext =
    payoutDraftEntry ||
    payoutDraftForm ||
    request.nextUrl.pathname.startsWith("/open/assistant-response/") ||
    request.nextUrl.pathname.startsWith("/assistant/c/") ||
    request.nextUrl.pathname === "/assistant-review" ||
    request.nextUrl.pathname.startsWith("/r/") ||
    request.nextUrl.pathname.startsWith("/receipt-approval/") ||
    request.nextUrl.pathname.startsWith("/open/receipt-approval/") ||
    request.nextUrl.pathname === "/storefront-preview" ||
    request.nextUrl.pathname === "/storefront/studio" ||
    request.nextUrl.pathname.startsWith("/storefront/updates/") ||
    loginNext?.startsWith("/assistant-review") ||
    loginNext?.startsWith("/open/assistant-response/") ||
    loginNext?.startsWith("/open/assistant-payout/") ||
    loginNext?.startsWith("/r/") ||
    loginNext?.startsWith("/receipt-approval/") ||
    (loginNext?.startsWith("/?") &&
      new URLSearchParams(loginNext.slice(2)).has("bankDraftId"))
  const withReviewPrivacy = (response: NextResponse) => {
    if (signupChat) {
      response.headers.set(
        "Content-Security-Policy",
        `frame-ancestors 'self' ${new URL(MARKETING_URL).origin}`,
      )
    }
    if (
      reviewContext ||
      signupChat ||
      paymentPage ||
      paymentLogin ||
      passwordRecovery ||
      emailPreferences
    ) {
      response.headers.set("Cache-Control", "private, no-store, max-age=0")
      response.headers.set("Referrer-Policy", "no-referrer")
      response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive")
    }
    return response
  }
  const hostname = request.headers.get("host") ?? ""
  const result = resolveTenantDomain(hostname, {
    platformDomain: PLATFORM_DOMAIN,
  })
  const isOwnPreviewHostname =
    process.env.VERCEL_ENV === "preview" &&
    Boolean(process.env.VERCEL_URL) &&
    hostname.toLowerCase() === process.env.VERCEL_URL?.toLowerCase()
  // The dedicated payment-link host serves only the public payment page and image.
  const isPaymentLinkHost =
    (paymentPage || paymentLogin) &&
    hostname.toLowerCase() === paymentLinkPublicHost()

  // Non-dashboard hostnames redirect to marketing.
  if (
    !isOwnPreviewHostname &&
    !isPaymentLinkHost &&
    result.kind === "tenant" &&
    result.surface !== "dashboard"
  ) {
    // Allow localhost through in dev
    if (!result.isLocalhost) {
      return withReviewPrivacy(NextResponse.redirect(new URL(MARKETING_URL)))
    }
  }

  // Auth guard: require the session cookie to be present
  const hasSessionCookie = BETTER_AUTH_SESSION_COOKIE_NAMES.some((cookieName) =>
    request.cookies.has(cookieName),
  )
  const isPublicBrandAsset =
    ["GET", "HEAD"].includes(request.method) &&
    PUBLIC_BRAND_ASSET_PATHS.has(request.nextUrl.pathname)
  const isPublicAppAssociation =
    ["GET", "HEAD"].includes(request.method) &&
    [
      "/.well-known/apple-app-site-association",
      "/.well-known/assetlinks.json",
    ].includes(request.nextUrl.pathname)

  if (
    !hasSessionCookie &&
    !isPublicBrandAsset &&
    !isPublicAppAssociation &&
    !paymentPage &&
    !passwordRecovery &&
    !emailPreferences &&
    !["/login", "/signup", "/signup/chat", "/staff-onboarding"].includes(
      request.nextUrl.pathname,
    )
  ) {
    const loginUrl = new URL("/login", request.nextUrl.origin)
    loginUrl.searchParams.set(
      "next",
      request.nextUrl.pathname +
        (payoutDraftEntry ? "" : request.nextUrl.search),
    )
    return withReviewPrivacy(NextResponse.redirect(loginUrl))
  }

  // Pass tenant and path context to route handlers.
  const requestHeaders = new Headers(request.headers)
  // Next's userland headers() hides Flight headers. Overwrite any inbound hint;
  // this selects read scheduling only, never authentication or permissions.
  requestHeaders.set(
    DASHBOARD_REQUEST_KIND_HEADER,
    dashboardRequestKind(request),
  )

  // The payment-link host names no tenant.
  if (!isPaymentLinkHost && result.kind === "tenant" && result.tenantSlug) {
    requestHeaders.set("x-tenant-slug", result.tenantSlug)
  }
  requestHeaders.set("x-tenant-surface", "dashboard")
  requestHeaders.set("x-is-custom-domain", result.isCustomDomain ? "1" : "0")
  requestHeaders.set("x-pathname", request.nextUrl.pathname)
  requestHeaders.set("x-search", request.nextUrl.search)

  return withReviewPrivacy(
    NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    }),
  )
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api).*)"],
}
