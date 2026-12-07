import "server-only"

import type { AppRouter } from "@ewatrade/api/trpc/routers/_app"
import {
  getTrustedPrivacyNetworkSource,
  getTrustedQaNetworkSource,
} from "@ewatrade/utils/qa-network-source"
import { TRPCClientError, createTRPCClient, httpLink } from "@trpc/client"
import superjson from "superjson"
import { resolveStorefrontApiOrigin } from "../api-origin"

/**
 * Web shop (H4) → API `shop.*`. The browser never holds the guest bearer: it
 * lives in an httpOnly cookie on this host and is sent server-side, with the
 * shopper's network (internal key + trusted client IP, as the dashboard does)
 * so per-network limits and install handoffs see the phone, not this server.
 */

export const SHOP_GUEST_COOKIE = "ewatrade.shop_guest"

export function shopGuestCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    secure: true,
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
  }
}

export function shopApi(input: {
  headers: Headers
  guestToken?: string | null
}) {
  const origin = resolveStorefrontApiOrigin({
    apiUrl: process.env.API_URL,
    publicApiUrl: process.env.NEXT_PUBLIC_API_URL,
  })
  const network = {
    env: process.env,
    getHeader: (name: string) => input.headers.get(name),
  }
  const clientAddress =
    getTrustedPrivacyNetworkSource(network) ??
    getTrustedQaNetworkSource(network)
  const internalKey = process.env.INTERNAL_API_KEY?.trim()
  return createTRPCClient<AppRouter>({
    links: [
      httpLink({
        url: `${origin}/api/trpc`,
        transformer: superjson,
        headers: () => ({
          "x-trpc-source": "storefront-shop",
          ...(input.guestToken
            ? { authorization: `Bearer ${input.guestToken}` }
            : {}),
          ...(internalKey && clientAddress
            ? {
                "x-ewatrade-client-ip": clientAddress,
                "x-internal-key": internalKey,
              }
            : {}),
        }),
      }),
    ],
  })
}

export type ShopWebError = { code: string; message: string; status: number }

/** Stable shopping error code + plain text, as the app reads them. */
export function shopWebError(error: unknown): ShopWebError {
  if (error instanceof TRPCClientError) {
    const data = (error.data ?? {}) as {
      shoppingErrorCode?: string
      httpStatus?: number
      code?: string
    }
    const status = data.httpStatus ?? 500
    if (status === 401)
      return {
        code: "SIGNED_OUT",
        message: "Your shopping session ended. Start again.",
        status,
      }
    return {
      code: data.shoppingErrorCode ?? data.code ?? "UNAVAILABLE",
      message:
        status >= 500
          ? "Something went wrong. Try again."
          : error.message || "Something went wrong. Try again.",
      status,
    }
  }
  return {
    code: "OFFLINE",
    message: "Can't reach ẸwáTrade right now. Try again.",
    status: 503,
  }
}
