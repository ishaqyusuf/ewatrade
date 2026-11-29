import type { StatusPillTone } from "@/components/mobile/green-till/kit"
import { formatMinorMoney } from "@ewatrade/utils"
import { multiplyExactDecimals } from "@ewatrade/utils/exact-decimal"

/**
 * Website requests (storefront orders and service requests) on the phone:
 * which list a request belongs in, how its status reads, and the WhatsApp
 * draft the business sends by hand. Facts come only from the saved request,
 * its Order and its quote.
 */

export const REQUEST_FILTERS = [
  "needs_action",
  "awaiting_payment",
  "paid",
  "done",
] as const
export type RequestFilter = (typeof REQUEST_FILTERS)[number]

export const REQUEST_FILTER_LABELS: Record<RequestFilter, string> = {
  needs_action: "Needs action",
  awaiting_payment: "Awaiting payment",
  paid: "Paid",
  done: "Done",
}

export type RequestStage =
  | "received"
  | "needs_information"
  | "quoted"
  | "confirmed"
  | "ready"
  | "completed"
  | "declined"
  | "withdrawn"
  | "cancelled"

export type RequestFacts = {
  stage: string
  /** Order payment status once confirmed; null before. */
  paymentStatus?: string | null
  /** A customer said "I have paid" and the business hasn't checked yet. */
  paymentToCheck?: boolean
}

const CLOSED = new Set(["completed", "declined", "withdrawn", "cancelled"])

export function requestFilterFor(facts: RequestFacts): RequestFilter {
  if (facts.stage === "received" || facts.stage === "needs_information")
    return "needs_action"
  if (CLOSED.has(facts.stage)) return "done"
  if (facts.paymentToCheck) return "needs_action"
  if (facts.stage === "quoted") return "awaiting_payment"
  return facts.paymentStatus === "PAID" ? "paid" : "awaiting_payment"
}

export function requestStatus(facts: RequestFacts): {
  label: string
  tone: StatusPillTone
} {
  switch (facts.stage) {
    case "received":
      return { label: "New", tone: "warn" }
    case "needs_information":
      return { label: "Waiting for customer", tone: "info" }
    case "quoted":
      return { label: "Quote sent", tone: "info" }
    case "declined":
      return { label: "Declined", tone: "muted" }
    case "withdrawn":
      return { label: "Withdrawn", tone: "muted" }
    case "cancelled":
      return { label: "Cancelled", tone: "muted" }
    case "completed":
      return { label: "Completed", tone: "ok" }
  }
  if (facts.paymentToCheck) return { label: "Payment to check", tone: "warn" }
  if (facts.stage === "ready")
    return facts.paymentStatus === "PAID"
      ? { label: "Ready · Paid", tone: "ok" }
      : { label: "Ready", tone: "info" }
  if (facts.paymentStatus === "PAID") return { label: "Paid", tone: "ok" }
  if (facts.paymentStatus === "PARTIALLY_PAID")
    return { label: "Part paid", tone: "info" }
  if (facts.paymentStatus === undefined || facts.paymentStatus === null)
    return { label: "Approved", tone: "info" }
  return { label: "Not paid", tone: "info" }
}

export function money(minor: number, currency: string) {
  return formatMinorMoney(minor, currency)
}

/** "2 min ago", "3 h ago", "4 d ago". */
export function requestAge(value: Date | string, now = Date.now()) {
  const minutes = Math.max(
    0,
    Math.round((now - new Date(value).getTime()) / 60_000),
  )
  if (minutes < 1) return "Just now"
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`
  return `${Math.floor(minutes / (24 * 60))} d ago`
}

/** "1.000" → "1", "2.500" → "2.5". */
export function quantityText(value: string | number) {
  const text = String(value)
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text
}

/** Same rule the server confirms delivery destinations with. */
export function hasDestination(value: unknown): value is string {
  if (typeof value !== "string") return false
  const length = value.trim().length
  return length >= 8 && length <= 300
}

/** Money typed as "1,500" or "1500.50" → minor units; null when invalid. */
export function parseMoneyInput(value: string) {
  const trimmed = value.replace(/[,\s₦]/g, "")
  if (!trimmed) return null
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(trimmed)) return null
  const [whole = "0", fraction = ""] = trimmed.split(".")
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"))
}

/** Exact line total in minor units, or null when it isn't a whole amount. */
export function exactLineTotalMinor(unitPriceMinor: number, quantity: string) {
  try {
    const whole = /^(\d+)(?:\.0+)?$/.exec(
      multiplyExactDecimals(String(unitPriceMinor), quantity),
    )
    const value = Number(whole?.[1])
    return whole && Number.isSafeInteger(value) ? value : null
  } catch {
    return null
  }
}

export type DraftFacts = {
  businessName: string
  customerName: string
  reference: string
  kind: "order" | "service"
  stage: string
  fulfilment?: "pickup" | "delivery"
  staffResponse?: string | null
  lines: { name: string; quantity: string; unitLabel?: string | null }[]
  order?: {
    orderNumber: string
    totalMinor: number
    deliveryFeeMinor?: number
    balanceMinor: number
    currencyCode: string
    paymentStatus: string
  } | null
  quote?: {
    totalMinor: number
    currencyCode: string
    expiresAt: string | null
  } | null
  preferredDate?: string | null
  /** Customer receipt / tracking link, when the API provides one. */
  receiptUrl?: string | null
  /** Open payment link, when one exists. */
  paymentUrl?: string | null
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || "there"
}

function itemsText(lines: DraftFacts["lines"]) {
  return lines
    .slice(0, 6)
    .map(
      (line) =>
        `• ${line.name} × ${line.quantity}${line.unitLabel ? ` ${line.unitLabel}` : ""}`,
    )
    .join("\n")
}

/** The WhatsApp message for the request's current status. */
export function requestDraftText(facts: DraftFacts) {
  const hello = facts.businessName
    ? `Hello ${firstName(facts.customerName)}, this is ${facts.businessName}.`
    : `Hello ${firstName(facts.customerName)}.`
  const ref = `request ${facts.reference}`
  const receipt = facts.receiptUrl
    ? `\n\nTrack it here: ${facts.receiptUrl}`
    : ""
  const pay = facts.paymentUrl ? `\n\nPay here: ${facts.paymentUrl}` : ""
  if (facts.order) {
    const currency = facts.order.currencyCode
    if (facts.stage === "completed")
      return `${hello} Order ${facts.order.orderNumber} is complete. Thank you for buying from us!${receipt}`
    if (facts.stage === "ready")
      return `${hello} Order ${facts.order.orderNumber} is ready${facts.fulfilment === "delivery" ? " and on its way" : " for pickup"}.${facts.order.balanceMinor > 0 ? ` Balance to pay: ${money(facts.order.balanceMinor, currency)}.${pay}` : ""}${receipt}`
    if (facts.order.paymentStatus === "PAID")
      return `${hello} Thank you, we've received full payment for order ${facts.order.orderNumber}. We'll let you know when it's ready.${receipt}`
    const amount = facts.order.deliveryFeeMinor
    const fee =
      amount !== undefined && (facts.fulfilment === "delivery" || amount > 0)
        ? `\nDelivery: ${amount === 0 ? "Free" : money(amount, currency)}`
        : ""
    return `${hello} We've confirmed your ${facts.kind === "order" ? "order" : "service"} (${ref}, order ${facts.order.orderNumber}).\n\n${itemsText(facts.lines)}${fee}\nTotal: ${money(facts.order.totalMinor, currency)}${facts.order.balanceMinor > 0 && facts.order.balanceMinor !== facts.order.totalMinor ? `\nBalance: ${money(facts.order.balanceMinor, currency)}` : ""}${pay || "\n\nWe'll send payment details next."}${receipt}`
  }
  switch (facts.stage) {
    case "needs_information":
      return `${hello} About your ${ref}: ${facts.staffResponse ?? "we have a quick question."}${receipt}`
    case "declined":
      return `${hello} Sorry, we can't take your ${ref}. ${facts.staffResponse ?? ""}`.trim()
    case "quoted":
      return facts.quote
        ? `${hello} Your quote for ${ref} is ready: ${money(facts.quote.totalMinor, facts.quote.currencyCode)}${facts.quote.expiresAt ? `, valid until ${new Date(facts.quote.expiresAt).toLocaleDateString("en-NG", { day: "numeric", month: "short" })}` : ""}. Please review and accept it.${receipt}`
        : `${hello} Your quote for ${ref} is ready.${receipt}`
    default:
      return `${hello} We've received your ${ref}:\n\n${itemsText(facts.lines)}${facts.preferredDate ? `\nPreferred date: ${facts.preferredDate}` : ""}\n\nWe're checking it now and will confirm the total before you pay.${receipt}`
  }
}

/** wa.me link to the customer's saved number; null when it isn't usable. */
export function whatsAppDraftUrl(
  phone: string | null | undefined,
  text: string,
) {
  const digits = phone?.replace(/\D/g, "") ?? ""
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}
