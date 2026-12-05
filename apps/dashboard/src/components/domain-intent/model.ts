import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { TRPCClientError } from "@trpc/client"

export type DomainIntent = NonNullable<RouterOutputs["domainIntent"]["current"]>
export type CheckoutResult = RouterOutputs["domainIntent"]["startCheckout"]
export type DomainSearchResult = RouterOutputs["domainSearch"]["search"]
export type DomainResultView = Extract<
  DomainSearchResult,
  { status: "ok" }
>["results"][number]
export type Money = { amountMinor: number; currencyCode: string }

export function formatMoney(money: Money | null | undefined) {
  if (!money) return "—"
  return new Intl.NumberFormat("en-NG", {
    currency: money.currencyCode,
    maximumFractionDigits: money.amountMinor % 100 === 0 ? 0 : 2,
    style: "currency",
  }).format(money.amountMinor / 100)
}

/** The API registers for one year at a time; renewals follow yearly. */
export const DOMAIN_YEARS = 1

/** Open = can still be paid for, and the owner hasn't chosen "Pay later". */
export function intentNeedsPayment(intent: DomainIntent | null | undefined) {
  if (!intent) return false
  if (intent.status === "PAID" || intent.status === "CANCELLED") return false
  if (intent.order?.paymentStatus === "PAID") return false
  return !intent.payLaterAt
}

/** List label for a saved intent on Settings → Domains. */
export function intentListState(intent: DomainIntent) {
  if (intent.status === "UNCHECKED")
    return { label: "Waiting for check", tone: "warn", canPay: true } as const
  if (intent.status === "TAKEN")
    return { label: "Taken", tone: "bad", canPay: true } as const
  if (intent.status === "AVAILABLE" || intent.status === "AWAITING_PAYMENT")
    return { label: "Ready to pay", tone: "ok", canPay: true } as const
  if (intent.status === "PAID")
    return { label: "Paid", tone: "info", canPay: false } as const
  return { label: "Cancelled", tone: "muted", canPay: false } as const
}

/**
 * What the payment page shows after `startCheckout`. `redirect` means go to
 * Paystack; every other kind is a screen.
 */
export type CheckoutView =
  | { kind: "redirect"; url: string }
  | { kind: "paid"; orderId: string | null }
  | { kind: "offline"; domain: string }
  | {
      kind: "taken"
      domain: string
      suggestions: DomainResultView[]
    }
  | { kind: "unavailable"; domain: string; reason: "premium" | "unpriced" }
  | { kind: "needs_registrant" }
  | { kind: "cancelled"; domain: string }

export function checkoutView(result: CheckoutResult): CheckoutView {
  switch (result.status) {
    case "checkout":
      return { kind: "redirect", url: result.checkoutUrl }
    case "paid":
      return { kind: "paid", orderId: result.orderId }
    case "offline":
      return { kind: "offline", domain: result.domain }
    case "taken":
      return {
        kind: "taken",
        domain: result.domain,
        suggestions: result.suggestions.filter((s) => s.purchasable),
      }
    case "unavailable":
      return {
        kind: "unavailable",
        domain: result.domain,
        reason: result.reason,
      }
    case "needs_registrant":
      return { kind: "needs_registrant" }
    case "cancelled":
      return { kind: "cancelled", domain: result.domain }
  }
}

export const CONNECTION_STEPS = [
  "Payment received",
  "Registering",
  "Pointing it to your store",
  "Turning on HTTPS",
  "Live",
] as const

/**
 * 0..4 = the step in progress (earlier ones are done); 5 = live.
 * Driven by the order's payment/registration status and, once registered,
 * the store connection's status (`DNS_CONFIGURING` → pointing,
 * `VERIFYING` → HTTPS, `ACTIVE` → live).
 */
export function connectionStage(input: {
  paymentStatus?: string | null
  registrationStatus?: string | null
  connectionStatus?: string | null
}) {
  if (input.connectionStatus === "ACTIVE") return 5
  if (input.paymentStatus !== "PAID") return 0
  if (input.registrationStatus !== "REGISTERED") return 1
  if (input.connectionStatus === "VERIFYING") return 3
  return 2
}

/** Problems that stop the animation and need words instead. */
export function connectionProblem(input: {
  paymentStatus?: string | null
  registrationStatus?: string | null
  connectionStatus?: string | null
}) {
  if (input.registrationStatus === "FAILED")
    return input.paymentStatus === "REFUNDED"
      ? "refunded"
      : input.paymentStatus === "REFUND_PENDING"
        ? "refund_pending"
        : "failed"
  if (input.registrationStatus === "UNCERTAIN") return "review"
  if (input.paymentStatus === "FAILED") return "payment_failed"
  if (input.connectionStatus === "FAILED") return "connection_failed"
  return null
}

/** `?domain=&intent=` on Settings → Domains (existing-business sign-in). */
export function settingsIntentParams(search: URLSearchParams) {
  const token = search.get("intent")?.trim() ?? ""
  const domain = search.get("domain")?.trim().toLowerCase() ?? ""
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(token)) return null
  return { token, domain }
}

/**
 * Decides what to do with a failed claim. Any answer from the server
 * (expired, used by someone else, not found, launch gate off) drops the
 * token quietly: signup must never be blocked by it. A network failure keeps
 * it for the next visit.
 */
export function claimFailureKeepsToken(cause: unknown) {
  return !(cause instanceof TRPCClientError) || !cause.data?.code
}
