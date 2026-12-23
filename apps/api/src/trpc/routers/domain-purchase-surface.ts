import { TRPCError } from "@trpc/server"

// The app identifies its surface independently of the checkout payload.
// This is a presentation restriction in addition to normal tenant and role checks.
export function isMobileDomainRequest(headers: Headers) {
  return headers.get("x-trpc-source")?.trim().toLowerCase() === "mobile"
}

export function requireWebsiteDomainPurchase(headers: Headers) {
  if (isMobileDomainRequest(headers)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Domain purchases are unavailable in the app.",
    })
  }
}

export function domainOrderForSurface<T extends { checkoutUrl: string | null }>(
  headers: Headers,
  order: T | null,
): (Omit<T, "checkoutUrl"> & { checkoutUrl: string | null }) | null {
  return order && isMobileDomainRequest(headers)
    ? { ...order, checkoutUrl: null }
    : order
}
