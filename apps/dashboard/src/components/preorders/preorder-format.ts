import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"

export type PreorderItem = RouterOutputs["preorders"]["items"]["items"][number]
export type PreorderBooking =
  RouterOutputs["preorders"]["bookings"]["bookings"][number]
export type BookingStatus = PreorderBooking["status"]
export type Tone = "neutral" | "ok" | "warn" | "info" | "bad"

/** Whole-naira amounts drop the ".00"; kobo stays visible. */
export function naira(minor: string | number | bigint, currencyCode: string) {
  return formatFinanceMoney(String(minor), currencyCode).replace(/\.00$/, "")
}

const DAY = 86_400_000
/** Day count since a due date, in WAT like the schedule. */
export function daysSince(date: Date | string, now = new Date()) {
  return Math.max(
    0,
    Math.floor((now.getTime() - new Date(date).getTime()) / DAY),
  )
}

export const LIVE_STATUSES: BookingStatus[] = [
  "HELD",
  "AWAITING_APPROVAL",
  "AWAITING_PAYMENT",
  "ACTIVE",
]

export function isLive(booking: Pick<PreorderBooking, "status">) {
  return LIVE_STATUSES.includes(booking.status)
}

export function itemState(item: PreorderItem): [string, Tone] {
  if (item.status === "CANCELLED") return ["Cancelled", "neutral"]
  if (item.status === "DRAFT") return ["Draft", "neutral"]
  if (item.status === "CLOSED") return ["Closed", "neutral"]
  switch (item.quota.state) {
    case "FULLY_BOOKED":
      return ["Fully booked", "ok"]
    case "CONFIRMED":
      return ["Confirmed", "ok"]
    case "DEADLINE_PASSED":
      return ["Deadline passed", "neutral"]
    case "GATHERING":
      return item.minUnits == null ? ["Open", "info"] : ["Gathering", "warn"]
    default:
      return ["Closed", "neutral"]
  }
}

function overdueDays(booking: PreorderBooking, now?: Date) {
  const line = booking.money.lines.find((l) => l.status === "OVERDUE")
  return line?.dueAt ? daysSince(line.dueAt, now) : 0
}

export function bookingChip(
  booking: PreorderBooking,
  now = new Date(),
): [string, Tone] {
  switch (booking.status) {
    case "HELD": {
      if (booking.money.paidMinor !== "0") return ["Transfer to verify", "warn"]
      const left = booking.holdExpiresAt
        ? Math.max(
            0,
            Math.ceil(
              (new Date(booking.holdExpiresAt).getTime() - now.getTime()) /
                3_600_000,
            ),
          )
        : null
      return [left == null ? "Held" : `Held · ${left}h left`, "warn"]
    }
    case "AWAITING_APPROVAL":
      return ["To approve", "info"]
    case "AWAITING_PAYMENT":
      return ["Awaiting payment", "info"]
    case "ACTIVE": {
      if (booking.money.overdue) {
        const days = overdueDays(booking, now)
        return [days ? `Overdue ${days}d` : "Overdue", "bad"]
      }
      return BigInt(booking.money.balanceMinor) <= 0n
        ? ["Paid up", "ok"]
        : ["Paying", "neutral"]
    }
    case "REFUND_PENDING":
      return ["Refund due", "warn"]
    case "REFUNDED":
      return ["Refunded", "neutral"]
    case "EXPIRED":
      return ["Hold expired", "neutral"]
    case "CANCELLED":
      return ["Cancelled", "neutral"]
    case "CONVERTED":
      return ["Converted to order", "ok"]
  }
}

export const BOOKING_FILTERS = [
  { id: "all", label: "All" },
  { id: "action", label: "Needs action" },
  { id: "paying", label: "Paying" },
  { id: "paid", label: "Paid up" },
  { id: "closed", label: "Closed" },
] as const
export type BookingFilter = (typeof BOOKING_FILTERS)[number]["id"]

export function bookingBucket(
  booking: PreorderBooking,
): Exclude<BookingFilter, "all"> {
  const { status, money } = booking
  if (
    status === "HELD" ||
    status === "AWAITING_APPROVAL" ||
    status === "REFUND_PENDING" ||
    (status === "ACTIVE" && money.overdue)
  )
    return "action"
  if (status === "ACTIVE" && BigInt(money.balanceMinor) <= 0n) return "paid"
  if (status === "ACTIVE" || status === "AWAITING_PAYMENT") return "paying"
  return "closed"
}

export type BookingAction =
  | "transfer"
  | "approve"
  | "refund"
  | "remind"
  | "booking"

export function primaryAction(
  booking: PreorderBooking,
): [BookingAction, string] | null {
  const { status, money } = booking
  if (status === "HELD") return ["transfer", "Verify transfer"]
  if (status === "AWAITING_APPROVAL") return ["approve", "Approve"]
  if (status === "REFUND_PENDING") return ["refund", "Record refund"]
  if (status === "ACTIVE" && money.overdue) return ["remind", "Remind"]
  if (
    (status === "ACTIVE" || status === "AWAITING_PAYMENT") &&
    BigInt(money.balanceMinor) > 0n
  )
    return ["transfer", "Record transfer"]
  return null
}

const DATE = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Africa/Lagos",
})
const SHORT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "Africa/Lagos",
})
export function dayText(value: Date | string | null | undefined, year = true) {
  if (!value) return "—"
  const date =
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Date(`${value}T12:00:00+01:00`)
      : new Date(value)
  return (year ? DATE : SHORT).format(date)
}

/** Amount still open on the next due line. */
export function nextDueOpen(booking: PreorderBooking) {
  const next = booking.money.nextDue
  if (!next) return null
  const line = booking.money.lines.find((l) => l.key === next.key)
  const open = line
    ? BigInt(line.amountMinor) - BigInt(line.paidMinor)
    : BigInt(next.amountMinor)
  return { ...next, openMinor: open > 0n ? open : 0n }
}

/** Amount to expect on a transfer: at-booking money for holds, else the next line. */
export function suggestedTransferMinor(booking: PreorderBooking) {
  if (booking.status === "HELD") {
    const left =
      BigInt(booking.money.atBookingMinor) - BigInt(booking.money.paidMinor)
    return left > 0n ? left : 0n
  }
  return nextDueOpen(booking)?.openMinor ?? 0n
}

export function reminderText({
  booking,
  itemName,
  businessName,
  bankLine,
}: {
  booking: PreorderBooking
  itemName: string
  businessName: string
  bankLine?: string | null
}) {
  const cur = booking.currencyCode
  const next = nextDueOpen(booking)
  const first = booking.customerName.trim().split(/\s+/)[0] ?? ""
  const lines = [
    `Hello ${first}, this is ${businessName}.`,
    "",
    `Your preorder ${booking.reference} (${booking.quantity} × ${itemName})${
      next
        ? ` has ${naira(next.openMinor, cur)} ${
            booking.money.overdue
              ? `overdue since ${dayText(next.dueAt)}`
              : next.dueAt
                ? `due ${dayText(next.dueAt)}`
                : "due now"
          }.`
        : " is fully paid."
    }`,
    "",
    `Paid so far: ${naira(booking.money.paidMinor, cur)} of ${naira(booking.money.totalMinor, cur)}.`,
  ]
  if (bankLine) lines.push(`Pay to: ${bankLine}`)
  lines.push("", "Please reply once you've paid. Thank you!")
  return lines.join("\n")
}

/** Digits-only WhatsApp number; Nigerian 0-prefixed numbers become 234…. */
export function whatsappNumber(phone: string) {
  const digits = phone.replace(/\D/g, "")
  if (digits.startsWith("0") && digits.length === 11)
    return `234${digits.slice(1)}`
  return digits
}

export function commandId(prefix: string) {
  return `${prefix}:${crypto.randomUUID()}`
}
