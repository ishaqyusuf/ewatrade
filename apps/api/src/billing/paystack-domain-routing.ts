import { isWebsiteDomainsLaunchApproved } from "@ewatrade/db/website-domains-launch-gate"
import { domainPaystackKey } from "@ewatrade/domains"
import {
  WebSubscriptionClient,
  webBillingEnvironment,
} from "@ewatrade/payments/web-subscriptions"
import { z } from "zod"
import { processDomainPaystackEvent } from "../domains/paystack-webhook"

const record = z.record(z.string(), z.unknown())
const facts = z.object({
  amount: z.number().int().positive(),
  currency: z.string().regex(/^[a-z]{3}$/i),
  status: z.string(),
})
const domainReference = /^domain_[a-f0-9]{32}$/
const refundTypes = new Set([
  "refund.pending",
  "refund.processing",
  "refund.failed",
  "refund.processed",
])

function refundReference(data: Record<string, unknown>) {
  const nested = record.safeParse(data.transaction).data?.reference
  const flat = data.transaction_reference
  if (flat != null && nested != null && flat !== nested)
    throw Error("Conflicting payment references.")
  const reference = flat ?? nested
  return reference == null ? undefined : z.string().min(1).parse(reference)
}

type Routing = {
  approved: () => boolean
  retrieve: (path: string) => Promise<Record<string, unknown>>
  accept: typeof processDomainPaystackEvent
}
const live: Routing = {
  approved: () => isWebsiteDomainsLaunchApproved(),
  async retrieve(path) {
    const mode = webBillingEnvironment()
    const key = domainPaystackKey()
    if (
      !mode ||
      !key ||
      key !== process.env.PAYSTACK_SUBSCRIPTION_SECRET_KEY?.trim()
    )
      throw Error("Invalid payment mode.")
    return new WebSubscriptionClient("paystack", mode, key).request(path)
  },
  accept: processDomainPaystackEvent,
}

// Called only after checking the signature on the original request bytes.
// Return false for subscription traffic. A failed domain event must never
// fall through to the subscription handler or be acknowledged as a success.
export async function routeSharedPaystackEvent(
  payload: unknown,
  deps: Routing = live,
) {
  const envelope = record.parse(payload)
  const event = z.string().parse(envelope.event)
  const charge = event === "charge.success"
  if (!charge && !refundTypes.has(event)) return false
  const data = record.parse(envelope.data)
  let reference = charge
    ? z.string().min(1).parse(data.reference)
    : refundReference(data)
  if (reference && !reference.startsWith("domain_")) return false
  if (reference && !domainReference.test(reference))
    throw Error("Malformed domain reference.")
  let verified: Record<string, unknown> | undefined
  if (!charge && (event === "refund.processed" || !reference)) {
    const id = z
      .union([
        z.number().positive().int().safe(),
        z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
      ])
      .parse(data.id ?? data.refund_reference)
    verified = await deps.retrieve(`/refund/${encodeURIComponent(String(id))}`)
    if (String(verified.id) !== String(id) && verified.refund_reference !== id)
      throw Error("Refund identity mismatch.")
    const original = refundReference(verified)
    if (!original || (reference && original !== reference))
      throw Error("Refund transaction mismatch.")
    if (!original.startsWith("domain_")) return false
    reference = original
  }
  if (!reference || !domainReference.test(reference) || !deps.approved())
    throw Error("Domain fulfillment unavailable.")
  if (charge) {
    const signed = facts.parse(data)
    const receipt = await deps.retrieve(`/transaction/verify/${reference}`)
    const payment = facts.parse(receipt)
    if (
      signed.status !== "success" ||
      payment.status !== "success" ||
      receipt.reference !== reference ||
      signed.amount !== payment.amount ||
      signed.currency !== payment.currency
    )
      throw Error("Payment receipt mismatch.")
    await deps.accept({ event, data: { ...payment, reference } })
  } else {
    const refund =
      event === "refund.processed" ? facts.parse(verified) : undefined
    if (refund && refund.status !== "processed")
      throw Error("Refund not settled.")
    const id = z
      .union([z.number().positive().int().safe(), z.string().min(1).max(128)])
      .parse(data.id ?? data.refund_reference)
    await deps.accept(
      { event, data: { ...refund, id, transaction_reference: reference } },
      refund,
    )
  }
  return true
}
