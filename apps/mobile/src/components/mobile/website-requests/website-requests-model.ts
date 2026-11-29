import type { StatusPillTone } from "@/components/mobile/green-till/kit"
import {
  type StorefrontLifecycle,
  storefrontLifecycleLabels,
} from "@ewatrade/storefront-contracts/lifecycle"
import { formatMinorMoney } from "@ewatrade/utils"
import { multiplyExactDecimals } from "@ewatrade/utils/exact-decimal"

/**
 * Website requests (storefront orders and service requests) on the phone:
 * which list a request belongs in and how its status reads. Status comes
 * from the shared storefront lifecycle, so the phone, the dashboard and the
 * customer's receipt agree.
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

const FILTER_OF: Record<StorefrontLifecycle, RequestFilter> = {
  submitted: "needs_action",
  needs_information: "needs_action",
  quoted: "needs_action",
  payment_claimed: "needs_action",
  approved: "awaiting_payment",
  awaiting_payment: "awaiting_payment",
  paid: "paid",
  ready: "paid",
  completed: "done",
  declined: "done",
  cancelled: "done",
  withdrawn: "done",
}

export function requestFilterFor(lifecycle: StorefrontLifecycle) {
  return FILTER_OF[lifecycle]
}

const TONE_OF: Record<StorefrontLifecycle, StatusPillTone> = {
  submitted: "warn",
  needs_information: "info",
  quoted: "info",
  approved: "info",
  awaiting_payment: "info",
  payment_claimed: "warn",
  paid: "ok",
  ready: "ok",
  completed: "ok",
  declined: "muted",
  cancelled: "muted",
  withdrawn: "muted",
}

export function requestStatus(lifecycle: StorefrontLifecycle): {
  label: string
  tone: StatusPillTone
} {
  return {
    label:
      lifecycle === "submitted" ? "New" : storefrontLifecycleLabels[lifecycle],
    tone: TONE_OF[lifecycle],
  }
}

/** Approved and not yet handed over: the business can still cancel. */
export function canCancelAfterApproval(lifecycle: StorefrontLifecycle) {
  return [
    "approved",
    "awaiting_payment",
    "payment_claimed",
    "paid",
    "ready",
  ].includes(lifecycle)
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

export type EmailSend = {
  emailKind: string
  status: string
  at: string | Date
  error: string | null
}

/** Latest attempt of this email kind (the list is newest first). */
export function latestEmail(emails: EmailSend[], kind: string | null) {
  if (!kind) return null
  return emails.find((email) => email.emailKind === kind) ?? null
}
