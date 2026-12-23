import {
  attachDomainCheckout,
  getDomainRegistrantProfile,
} from "@ewatrade/db/queries"
import {
  PaystackClient,
  createDomainProvider,
  decryptRegistrant,
  domainPaystackKey,
  sharedDomainPaystack,
} from "@ewatrade/domains"
import { runProviderOperation } from "@ewatrade/errors"
import { isWebReconciliationConfigured } from "@ewatrade/payments/web-subscriptions"
import { TRPCError } from "@trpc/server"

import { isDomainCheckoutStarted } from "./checkout-reuse"

type Db = Parameters<typeof getDomainRegistrantProfile>[0]

export type PaystackInitializer = Pick<PaystackClient, "initializeTransaction">

export function requireDomainEnv(name: string) {
  const value = process.env[name]?.trim()

  if (!value) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `${name} is not configured.`,
    })
  }

  return value
}

export function paystackFromEnv(): PaystackInitializer {
  const secretKey = domainPaystackKey()
  if (
    !secretKey ||
    (sharedDomainPaystack() &&
      (!isWebReconciliationConfigured() ||
        secretKey !== process.env.PAYSTACK_SUBSCRIPTION_SECRET_KEY?.trim()))
  )
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Domain payments are unavailable.",
    })
  return new PaystackClient({ secretKey })
}

export function assertDomainRegistrationReady(
  provider: "GO54" | "OPENPROVIDER",
) {
  createDomainProvider(provider)
  requireDomainEnv("VERCEL_STOREFRONT_PROJECT_ID")
  requireDomainEnv("VERCEL_API_TOKEN")
}

type CheckoutOrder = {
  amountMinor: number
  checkoutUrl: string | null
  currencyCode: string
  id: string
  normalizedDomain: string
  paymentReference: string
  paymentStatus: string
  provider: string
}

/**
 * The Paystack half of a domain checkout, shared by `domains.createCheckout`
 * and the domain-first `domainIntent.startCheckout`. A started order is
 * returned as is: Paystack refuses a second initialize with one reference,
 * and a paid order must never go back to payment.
 */
export async function initializeDomainOrderCheckout<
  Order extends CheckoutOrder,
>(
  db: Db,
  input: {
    callbackUrl: (orderId: string) => string
    metadata?: Record<string, string>
    order: Order
    paystack?: PaystackInitializer
    /** Registration and Vercel attach must be possible before charging. */
    assertLiveReady?: (provider: "GO54" | "OPENPROVIDER") => void
    tenantId: string
  },
) {
  const { order, tenantId } = input

  if (isDomainCheckoutStarted(order)) {
    return order
  }

  const profile = await getDomainRegistrantProfile(db, { tenantId })

  if (!profile) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Save the domain owner details before checkout.",
    })
  }

  if (order.provider === "EXTERNAL") {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "External domains do not use registrar checkout.",
    })
  }
  ;(input.assertLiveReady ?? assertDomainRegistrationReady)(
    order.provider as "GO54" | "OPENPROVIDER",
  )
  const registrant = decryptRegistrant(profile.encryptedPayload)
  const paystack = input.paystack ?? paystackFromEnv()
  const checkout = await runProviderOperation(
    "payment",
    "domains.checkout.initialize",
    () =>
      paystack.initializeTransaction({
        amountMinor: order.amountMinor,
        callbackUrl: input.callbackUrl(order.id),
        currencyCode: order.currencyCode,
        email: registrant.email,
        metadata: {
          ...input.metadata,
          domain: order.normalizedDomain,
          domainOrderId: order.id,
          tenantId,
        },
        reference: order.paymentReference,
      }),
  )

  return attachDomainCheckout(
    db as Parameters<typeof attachDomainCheckout>[0],
    {
      checkoutUrl: checkout.authorizationUrl,
      orderId: order.id,
      paymentReference: order.paymentReference,
      tenantId,
    },
  )
}
