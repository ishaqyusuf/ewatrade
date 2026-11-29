/**
 * Storefront request lifecycle shared by the receipt page, the dashboard inbox,
 * the mobile requests screens and the API. One pure derivation from canonical
 * facts (request status, its Order, the open payment link and the latest
 * customer payment report), so every surface shows the same status.
 */

export const storefrontLifecycleStatuses = [
  "submitted",
  "needs_information",
  "quoted",
  "approved",
  "awaiting_payment",
  "payment_claimed",
  "paid",
  "ready",
  "completed",
  "declined",
  "cancelled",
  "withdrawn",
] as const
export type StorefrontLifecycle = (typeof storefrontLifecycleStatuses)[number]

export type StorefrontLifecycleFacts = {
  /** StorefrontOrderRequest.status or ServiceRequest.status. */
  requestStatus: string
  /** Latest issued quote version status (services only). */
  quoteStatus?: string | null
  order: { status: string; paymentStatus: string } | null
  /** Newest open payment link on the Order, if any. */
  link: { closedAt?: Date | string | null } | null
  /** Newest submitted/decided customer report on that link. */
  reportStatus: string | null
  readyAt: Date | string | null
  cancelledAt: Date | string | null
}

export function storefrontLifecycle(
  facts: StorefrontLifecycleFacts,
): StorefrontLifecycle {
  const order = facts.order
  if (order) {
    if (
      facts.cancelledAt ||
      order.status === "CANCELLED" ||
      order.status === "REFUNDED"
    )
      return "cancelled"
    if (order.status === "COMPLETED") return "completed"
    if (facts.readyAt) return "ready"
    if (order.paymentStatus === "PAID") return "paid"
    if (facts.reportStatus === "SUBMITTED") return "payment_claimed"
    if (facts.link && !facts.link.closedAt) return "awaiting_payment"
    return "approved"
  }
  if (facts.cancelledAt) return "cancelled"
  switch (facts.requestStatus) {
    case "DECLINED":
      return "declined"
    case "WITHDRAWN":
      return "withdrawn"
    case "NEEDS_INFORMATION":
      return "needs_information"
    case "CONFIRMED":
    case "CONVERTED":
      return "approved"
    default:
      return facts.quoteStatus === "ISSUED" || facts.requestStatus === "QUOTED"
        ? "quoted"
        : "submitted"
  }
}

/** Customer timeline steps in order; terminal states replace the tail. */
export const storefrontLifecycleSteps = [
  "submitted",
  "approved",
  "awaiting_payment",
  "payment_claimed",
  "paid",
  "ready",
  "completed",
] as const

export function storefrontLifecycleStepIndex(status: StorefrontLifecycle) {
  if (status === "needs_information" || status === "quoted") return 0
  return (storefrontLifecycleSteps as readonly string[]).indexOf(status)
}

export const storefrontLifecycleLabels: Record<StorefrontLifecycle, string> = {
  submitted: "Submitted",
  needs_information: "Waiting for customer",
  quoted: "Quote sent",
  approved: "Approved",
  awaiting_payment: "Awaiting payment",
  payment_claimed: "Payment claimed",
  paid: "Paid",
  ready: "Ready",
  completed: "Completed",
  declined: "Declined",
  cancelled: "Cancelled",
  withdrawn: "Withdrawn",
}

export const storefrontCustomerEmailKinds = [
  "request_received",
  "approved",
  "payment_claim_received",
  "payment_confirmed",
  "payment_claim_rejected",
  "ready_for_pickup",
  "out_for_delivery",
  "completed",
  "declined",
  "cancelled",
  "quote_sent",
] as const
export type StorefrontCustomerEmailKind =
  (typeof storefrontCustomerEmailKinds)[number]

/** The email that fits the current status, or null when there is none. */
export function storefrontLifecycleEmailKind(input: {
  status: StorefrontLifecycle
  fulfilment?: "pickup" | "delivery" | null
  claimRejected?: boolean
}): StorefrontCustomerEmailKind | null {
  switch (input.status) {
    case "submitted":
      return "request_received"
    case "quoted":
      return "quote_sent"
    case "approved":
      return "approved"
    case "awaiting_payment":
      return input.claimRejected ? "payment_claim_rejected" : "approved"
    case "payment_claimed":
      return "payment_claim_received"
    case "paid":
      return "payment_confirmed"
    case "ready":
      return input.fulfilment === "delivery"
        ? "out_for_delivery"
        : "ready_for_pickup"
    case "completed":
      return "completed"
    case "declined":
      return "declined"
    case "cancelled":
      return "cancelled"
    default:
      return null
  }
}

export type StorefrontDraftFacts = {
  status: StorefrontLifecycle
  kind: "order" | "service"
  businessName: string
  customerName: string
  reference: string
  fulfilment?: "pickup" | "delivery" | null
  reason?: string | null
  lines: { name: string; quantity: string; unitLabel?: string | null }[]
  order?: {
    orderNumber: string
    totalMinor: number
    balanceMinor: number
    deliveryFeeMinor?: number | null
    currencyCode: string
  } | null
  quote?: { totalMinor: number; currencyCode: string } | null
  receiptUrl?: string | null
  claimRejected?: boolean
  /** The open payment link expired; a new one has to be sent. */
  paymentExpired?: boolean
}

export function formatStorefrontMoney(minor: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency,
      maximumFractionDigits: minor % 100 === 0 ? 0 : 2,
    }).format(minor / 100)
  } catch {
    return `${currency} ${(minor / 100).toFixed(2)}`
  }
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || "there"
}

function itemsText(lines: StorefrontDraftFacts["lines"]) {
  return lines
    .slice(0, 6)
    .map(
      (line) =>
        `• ${line.name} × ${line.quantity}${line.unitLabel ? ` ${line.unitLabel}` : ""}`,
    )
    .join("\n")
}

/**
 * WhatsApp/copy message for the customer at the current status. Built from saved
 * facts only; the business reviews it and presses Send in WhatsApp.
 */
export function storefrontLifecycleDraftText(facts: StorefrontDraftFacts) {
  const hello = `Hello ${firstName(facts.customerName)}, this is ${facts.businessName}.`
  const ref = `request ${facts.reference}`
  const link = facts.receiptUrl ?? null
  const order = facts.order
  const money = (minor: number) =>
    formatStorefrontMoney(minor, order?.currencyCode ?? "NGN")
  const what = facts.kind === "order" ? "order" : "booking"
  const track = link ? `\n\nTrack it here: ${link}` : ""
  switch (facts.status) {
    case "needs_information":
      return `${hello} About your ${ref}: ${facts.reason ?? "we have a quick question."}${track}`
    case "quoted":
      return facts.quote
        ? `${hello} Your quote for ${ref} is ready: ${formatStorefrontMoney(facts.quote.totalMinor, facts.quote.currencyCode)}. Review and accept it here.${track}`
        : `${hello} Your quote for ${ref} is ready.${track}`
    case "approved":
    case "awaiting_payment": {
      if (!order)
        return `${hello} We've approved your ${ref}. We'll send the total next.${track}`
      const fee =
        order.deliveryFeeMinor !== undefined &&
        order.deliveryFeeMinor !== null &&
        (facts.fulfilment === "delivery" || order.deliveryFeeMinor > 0)
          ? `\nDelivery: ${order.deliveryFeeMinor === 0 ? "Free" : money(order.deliveryFeeMinor)}`
          : ""
      const head = facts.claimRejected
        ? `${hello} We haven't received your payment for order ${order.orderNumber} yet. Please check the transfer and try again.`
        : `${hello} We've approved your ${what} (${ref}, order ${order.orderNumber}).\n\n${itemsText(facts.lines)}${fee}\nTotal: ${money(order.totalMinor)}`
      if (facts.status === "awaiting_payment" && facts.paymentExpired)
        return `${hello} The payment details for order ${order.orderNumber} have expired. We'll send you new ones shortly.${track}`
      const pay =
        facts.status === "awaiting_payment" && link
          ? `\n\nPay ${money(order.balanceMinor)} by bank transfer. The account details are here, and tap "I've paid" when done: ${link}`
          : link
            ? `\n\nWe'll share payment details here: ${link}`
            : ""
      return `${head}${pay}`
    }
    case "payment_claimed":
      return `${hello} Thanks, we've got your payment notice for ${order ? `order ${order.orderNumber}` : ref}. We'll confirm once it arrives.${track}`
    case "paid":
      return `${hello} Thank you, we've received your payment${order ? ` for order ${order.orderNumber}` : ""}. We'll let you know when it's ready.${track}`
    case "ready":
      return facts.fulfilment === "delivery"
        ? `${hello} Your ${what}${order ? ` ${order.orderNumber}` : ""} is on its way.${track}`
        : `${hello} Your ${what}${order ? ` ${order.orderNumber}` : ""} is ready for pickup.${track}`
    case "completed":
      return `${hello} Your ${what}${order ? ` ${order.orderNumber}` : ""} is complete. Thank you for shopping with us.${track}`
    case "declined":
      return `${hello} Sorry, we can't take your ${ref}.${facts.reason ? ` ${facts.reason}` : ""}${track}`
    case "cancelled":
      return `${hello} Your ${what}${order ? ` ${order.orderNumber}` : ` ${ref}`} has been cancelled.${facts.reason ? ` ${facts.reason}` : ""}${track}`
    case "withdrawn":
      return `${hello} We've noted that you withdrew your ${ref}.`
    default:
      return `${hello} We've received your ${ref}:\n\n${itemsText(facts.lines)}\n\nWe're checking it now and will confirm the total before you pay.${track}`
  }
}

export function storefrontWhatsAppUrl(
  phoneE164: string | null | undefined,
  text: string,
) {
  const digits = phoneE164?.replace(/\D/g, "") ?? ""
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}
