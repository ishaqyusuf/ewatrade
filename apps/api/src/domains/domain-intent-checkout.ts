import { randomUUID } from "node:crypto"
import { domainPricing } from "./exchange-rate"

import type { DomainAvailability } from "@ewatrade/domains"
import { TRPCError } from "@trpc/server"

import {
  type DomainSearchCheck,
  type DomainSearchResultView,
  type DomainTld,
  type RetailMoney,
  checkSingleDomain,
  findDomainSuggestions,
  retailPriceForAvailability,
} from "./domain-search"

export type DomainIntentStatusName =
  | "UNCHECKED"
  | "AVAILABLE"
  | "TAKEN"
  | "AWAITING_PAYMENT"
  | "PAID"
  | "CANCELLED"

export type IntentForCheckout = {
  checkoutAttempt: number
  domainOrder: {
    amountMinor: number
    checkoutUrl: string | null
    currencyCode: string
    id: string
    paymentStatus: string
  } | null
  id: string
  normalizedDomain: string
  status: DomainIntentStatusName
  storeId: string | null
  tld: string
}

export type CheckoutOrder = {
  amountMinor: number
  checkoutUrl: string | null
  currencyCode: string
  id: string
  normalizedDomain: string
  paymentReference: string
  paymentStatus: string
  provider: string
}

export type IntentCheckoutPorts = {
  search: DomainSearchCheck
  loadIntent(): Promise<IntentForCheckout | null>
  registrantProfileId(): Promise<string | null>
  recordCheck(input: {
    isPremium: boolean
    status: "AVAILABLE" | "TAKEN"
  }): Promise<unknown>
  /** Compare-and-set on the intent's attempt counter. */
  reserveAttempt(expected: number): Promise<boolean>
  createQuote(input: {
    availability: DomainAvailability
    rateExpiresAt?: number
    exchangeRate: string | null
    providerCost: { amountMinor: number; currencyCode: string }
    registration: RetailMoney
    renewal: RetailMoney | null
    storeId: string
    tld: string
  }): Promise<{ id: string }>
  createOrder(input: {
    idempotencyKey: string
    paymentReference: string
    quoteId: string
    registrantProfileId: string
  }): Promise<CheckoutOrder>
  /** Links the order before Paystack so a crash mid-way is resumable. */
  linkOrder(orderId: string): Promise<unknown>
  /** Reused `createCheckout` internals (Paystack initialize + attach). */
  initializeCheckout(order: CheckoutOrder): Promise<CheckoutOrder>
  newPaymentReference?: () => string
  env?: Record<string, string | undefined>
}

export type IntentCheckoutResult =
  | {
      status: "checkout"
      domain: string
      orderId: string
      checkoutUrl: string
      amount: RetailMoney
      reused: boolean
    }
  | { status: "paid"; domain: string; orderId: string | null }
  | { status: "offline"; domain: string }
  | {
      status: "taken"
      domain: string
      suggestions: DomainSearchResultView[]
    }
  | {
      status: "unavailable"
      domain: string
      reason: "premium" | "unpriced"
    }
  | { status: "needs_registrant"; domain: string }
  | { status: "cancelled"; domain: string }

const SETTLED = new Set(["PAID", "REFUND_PENDING", "REFUNDED"])
const OPEN_ORDER = new Set(["CREATED", "PENDING"])

function checkoutOf(
  intent: IntentForCheckout,
  order: CheckoutOrder,
  reused: boolean,
): IntentCheckoutResult {
  if (!order.checkoutUrl) {
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message: "Payment could not be started. Try again.",
    })
  }
  return {
    amount: {
      amountMinor: order.amountMinor,
      currencyCode: order.currencyCode,
    },
    checkoutUrl: order.checkoutUrl,
    domain: intent.normalizedDomain,
    orderId: order.id,
    reused,
    status: "checkout",
  }
}

/**
 * Pay-last checkout for a bound domain intent. Re-checks the name through
 * the search service first; offline or taken returns that state and charges
 * nothing. An open checkout for the intent is reused, so retries and double
 * clicks never create a second payment.
 */
export async function startDomainIntentCheckout(
  ports: IntentCheckoutPorts,
): Promise<IntentCheckoutResult> {
  const intent = await ports.loadIntent()

  if (!intent) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Domain request not found.",
    })
  }

  const domain = intent.normalizedDomain

  if (intent.status === "CANCELLED") return { domain, status: "cancelled" }
  if (
    intent.status === "PAID" ||
    (intent.domainOrder && SETTLED.has(intent.domainOrder.paymentStatus))
  ) {
    return { domain, orderId: intent.domainOrder?.id ?? null, status: "paid" }
  }
  if (!intent.storeId) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Finish setting up your store before paying for the domain.",
    })
  }

  const registrantProfileId = await ports.registrantProfileId()
  if (!registrantProfileId) return { domain, status: "needs_registrant" }

  const check = await checkSingleDomain(ports.search, domain)

  if (check.status === "offline") return { domain, status: "offline" }

  await ports.recordCheck({
    isPremium: check.availability.isPremium,
    status: check.status === "taken" ? "TAKEN" : "AVAILABLE",
  })

  if (check.status === "taken") {
    const label = domain.slice(0, -(intent.tld.length + 1))
    return {
      domain,
      status: "taken",
      suggestions: await findDomainSuggestions(
        ports.search,
        { label, tld: intent.tld as DomainTld },
        ports.env,
      ),
    }
  }

  if (check.availability.isPremium) {
    return { domain, reason: "premium", status: "unavailable" }
  }

  const pricing = ports.env
    ? { env: ports.env, rateExpiresAt: undefined }
    : await domainPricing([check.availability])
  const retail = retailPriceForAvailability(check.availability, pricing.env)
  if (!retail) return { domain, reason: "unpriced", status: "unavailable" }

  // Reuse the open checkout: one intent never has two live payments.
  const existing = intent.domainOrder
  if (existing && OPEN_ORDER.has(existing.paymentStatus)) {
    if (existing.checkoutUrl) {
      return checkoutOf(
        intent,
        {
          ...existing,
          normalizedDomain: domain,
          paymentReference: "",
          provider: "",
        },
        true,
      )
    }
  }

  const attempt = intent.checkoutAttempt
  if (!(await ports.reserveAttempt(attempt))) {
    // A concurrent request reserved this attempt; hand back its checkout.
    const current = await ports.loadIntent()
    const order = current?.domainOrder
    if (current && order?.checkoutUrl && OPEN_ORDER.has(order.paymentStatus)) {
      return checkoutOf(
        current,
        {
          ...order,
          normalizedDomain: domain,
          paymentReference: "",
          provider: "",
        },
        true,
      )
    }
    throw new TRPCError({
      code: "CONFLICT",
      message: "Checkout is already starting. Try again in a moment.",
    })
  }

  const quote = await ports.createQuote({
    availability: check.availability,
    rateExpiresAt: pricing.rateExpiresAt,
    exchangeRate: retail.exchangeRate,
    providerCost: retail.providerCost,
    registration: retail.registration,
    renewal: retail.renewal,
    storeId: intent.storeId,
    tld: intent.tld,
  })
  const order = await ports.createOrder({
    idempotencyKey: `domain-intent:${intent.id}:${attempt + 1}`,
    paymentReference:
      ports.newPaymentReference?.() ??
      `domain_${randomUUID().replaceAll("-", "")}`,
    quoteId: quote.id,
    registrantProfileId,
  })
  await ports.linkOrder(order.id)
  const started = await ports.initializeCheckout(order)
  return checkoutOf(intent, started, false)
}
