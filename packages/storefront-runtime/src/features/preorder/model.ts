import {
  type PreorderLineStatus,
  type PreorderPlan,
  type PreorderScheduleLine,
  buildPreorderSchedule,
} from "@ewatrade/storefront-contracts/preorders"

/**
 * Buyer-side preorder views. Shapes mirror the storefront preorder server
 * actions (money in kobo numbers, dates as ISO strings or `YYYY-MM-DD`).
 */

export type PreorderItemState =
  | "GATHERING"
  | "CONFIRMED"
  | "FULLY_BOOKED"
  | "DEADLINE_PASSED"
  | "CLOSED"

export type PreorderStage = "IN_PRODUCTION" | "SHIPPED" | "ARRIVED"

export type PreorderProgress = {
  stage: PreorderStage | null
  updatedAt: string | null
  /** Always an estimate. */
  estimatedArrivalAt: string | null
}

export type StorefrontPreorderFactsView = {
  preorderItemId: string
  offeringId: string
  itemName: string
  optionName: string
  currencyCode: string
  unitPriceMinor: number
  shippingMode: "FIXED" | "LATER"
  unitShippingMinor: number | null
  shippingDueDate: string | null
  paymentMode: "PAY_TO_BOOK" | "VERIFY_THEN_PAY"
  holdHours: number
  commitDeadline: string
  state: PreorderItemState
  minUnits: number | null
  confirmedUnits: number | null
  /** Present only when places are low. */
  placesLeft: number | null
  acceptingBookings: boolean
  plan: PreorderPlan & { id: string }
  termsText: string
  progress: PreorderProgress
}

export type PreorderBookingStatus =
  | "HELD"
  | "AWAITING_APPROVAL"
  | "AWAITING_PAYMENT"
  | "ACTIVE"
  | "EXPIRED"
  | "CANCELLED"
  | "CONVERTED"
  | "REFUND_PENDING"
  | "REFUNDED"

export type PreorderBookingLine = PreorderScheduleLine & {
  dueAt: string | null
  paidMinor: number
  status: PreorderLineStatus
}

export type StorefrontPreorderBookingView = {
  businessName: string
  reference: string
  status: PreorderBookingStatus
  revision: number
  paymentMode: "PAY_TO_BOOK" | "VERIFY_THEN_PAY"
  customerName: string
  itemName: string | null
  optionName: string | null
  quantity: number
  currencyCode: string
  unitPriceMinor: number
  unitShippingMinor: number | null
  shippingPending: boolean
  holdExpiresAt: string | null
  bookedAt: string
  approvedAt: string | null
  termsText: string
  termsAcceptedAt: string
  totalMinor: number
  paidMinor: number
  balanceMinor: number
  overdue: boolean
  nextDue: {
    key: string
    amountMinor: number
    dueAt: string | null
    status: PreorderLineStatus
  } | null
  lines: PreorderBookingLine[]
  bank: {
    bankName: string | null
    accountNumber: string
    accountHolder: string | null
  } | null
  progress: PreorderProgress
  canCancel: boolean
  orderId: string | null
}

export type PreorderFailure = {
  ok: false
  code?: string
  message: string
  field?: string
  fields?: Record<string, string>
}

/** Server actions the storefront host supplies through the commerce adapter. */
export type StorefrontPreorderActions = {
  read(
    itemId: string,
  ): Promise<
    { ok: true; items: StorefrontPreorderFactsView[] } | PreorderFailure
  >
  book(input: unknown): Promise<
    | {
        ok: true
        reference: string
        status: "HELD" | "AWAITING_APPROVAL"
        holdExpiresAt: string | null
        bookingPath: string
      }
    | PreorderFailure
  >
}

export type StorefrontPreorderBookingActions = {
  cancel(
    token: string,
    request: unknown,
  ): Promise<{ ok: true; status: "CANCELLED" } | PreorderFailure>
}

/** Schedule for a quantity, from the same math the server uses. */
export function preorderScheduleFor(
  facts: StorefrontPreorderFactsView,
  quantity: number,
) {
  const lines = buildPreorderSchedule({
    plan: facts.plan,
    unitPriceMinor: facts.unitPriceMinor,
    quantity,
    unitShippingMinor: facts.unitShippingMinor,
    shippingMode: facts.shippingMode,
    shippingDueDate: facts.shippingDueDate,
  })
  const totalMinor = lines.reduce((sum, line) => sum + line.amountMinor, 0)
  const nowMinor = lines
    .filter((line) => line.atBooking)
    .reduce((sum, line) => sum + line.amountMinor, 0)
  return { lines, totalMinor, nowMinor }
}

export function preorderLineLabel(line: PreorderScheduleLine) {
  if (line.kind === "FULL") return "Full payment"
  if (line.kind === "DEPOSIT") return "Deposit"
  if (line.kind === "INSTALMENT") return "Instalment"
  if (line.kind === "BALANCE") return "Balance"
  return "Shipping"
}

const dayFormat = new Intl.DateTimeFormat("en-NG", {
  day: "numeric",
  month: "short",
  timeZone: "Africa/Lagos",
})
const dayTimeFormat = new Intl.DateTimeFormat("en-NG", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Africa/Lagos",
})
const monthFormat = new Intl.DateTimeFormat("en-NG", {
  month: "short",
  year: "numeric",
  timeZone: "Africa/Lagos",
})

/** `YYYY-MM-DD` → "15 Jan" (business days are WAT). */
export function preorderDay(date: string) {
  return dayFormat.format(new Date(`${date}T12:00:00+01:00`))
}
export function preorderDayTime(iso: string) {
  return dayTimeFormat.format(new Date(iso))
}
export function preorderInstantDay(iso: string) {
  return dayFormat.format(new Date(iso))
}
export function preorderMonth(iso: string) {
  return monthFormat.format(new Date(iso))
}

export function preorderLineDue(line: PreorderScheduleLine) {
  if (line.atBooking) return "Due at booking"
  if (line.dueDate) return `By ${preorderDay(line.dueDate)}`
  return "Date to be set"
}

export type PreorderStatusView = {
  tone: "info" | "ok" | "low" | "out" | "muted"
  label: string
  detail: string | null
  progress: number | null
}

export function preorderStatus(
  facts: StorefrontPreorderFactsView,
): PreorderStatusView {
  if (facts.state === "DEADLINE_PASSED" || facts.state === "CLOSED")
    return {
      tone: "muted",
      label: "Bookings closed",
      detail: null,
      progress: null,
    }
  if (facts.state === "FULLY_BOOKED")
    return { tone: "out", label: "Fully booked", detail: null, progress: null }
  if (
    facts.state === "GATHERING" &&
    facts.minUnits !== null &&
    facts.confirmedUnits !== null
  )
    return {
      tone: "info",
      label: "Gathering",
      detail: `${facts.confirmedUnits} of ${facts.minUnits} booked to start`,
      progress: Math.min(1, facts.confirmedUnits / Math.max(1, facts.minUnits)),
    }
  if (facts.minUnits !== null)
    return {
      tone: "ok",
      label: "Confirmed",
      detail: "Going ahead",
      progress: null,
    }
  return {
    tone: "info",
    label: "Open for preorder",
    detail: null,
    progress: null,
  }
}

export const PREORDER_STAGES: { stage: PreorderStage; label: string }[] = [
  { stage: "IN_PRODUCTION", label: "In production" },
  { stage: "SHIPPED", label: "Shipped" },
  { stage: "ARRIVED", label: "Arrived in Nigeria" },
]

/** Booking status in the buyer's words. */
export function preorderBookingHeadline(
  booking: StorefrontPreorderBookingView,
) {
  switch (booking.status) {
    case "HELD":
      return "Pay to keep your place"
    case "AWAITING_APPROVAL":
      return "Request sent"
    case "AWAITING_PAYMENT":
      return "Approved. Pay to confirm"
    case "ACTIVE":
      return booking.overdue ? "A payment is overdue" : "Booking confirmed"
    case "CONVERTED":
      return "Your order is ready"
    case "EXPIRED":
      return "Your hold has ended"
    case "CANCELLED":
      return "Booking cancelled"
    case "REFUND_PENDING":
      return "Refund pending"
    case "REFUNDED":
      return "Refunded"
  }
}
