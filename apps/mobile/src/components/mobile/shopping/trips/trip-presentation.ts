import { formatShoppingMoney } from "../receipt/receipt-math"

export type ShoppingTripStatus =
  | "OPEN"
  | "AWAITING_RECEIPT"
  | "RECONCILED"
  | "CANCELLED"

export type TripPill = {
  label: string
  tone: "info" | "muted" | "ok" | "warn"
}

/** The status pill on a trip row and the trip hero. */
export function tripStatusPill(
  trip: { status: ShoppingTripStatus; differenceMinor: number | null },
  currencyCode: string,
): TripPill {
  if (trip.status === "OPEN") return { label: "Shopping", tone: "info" }
  if (trip.status === "AWAITING_RECEIPT")
    return { label: "Needs receipt", tone: "warn" }
  if (trip.status === "CANCELLED") return { label: "Cancelled", tone: "muted" }
  return trip.differenceMinor
    ? {
        label: `${formatShoppingMoney(Math.abs(trip.differenceMinor), currencyCode)} off`,
        tone: "warn",
      }
    : { label: "Saved", tone: "ok" }
}

/** What a trip cost: the receipt once saved, otherwise the priced cart. */
export function tripSpendMinor(trip: {
  status: ShoppingTripStatus
  receiptTotalMinor: number | null
  pricedTotalMinor: number
}) {
  if (trip.status === "CANCELLED") return 0
  return trip.status === "RECONCILED" && trip.receiptTotalMinor !== null
    ? trip.receiptTotalMinor
    : trip.pricedTotalMinor
}

/** "Today, 11:20 am", "Yesterday, 4:05 pm" or "3 Dec, 9:12 am". */
export function formatTripWhen(value: Date | string, now = new Date()) {
  const date = new Date(value)
  const time = date
    .toLocaleTimeString("en-GB", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
    .replace(
      /\s?([ap])\.?m\.?/i,
      (_, half: string) => ` ${half.toLowerCase()}m`,
    )
  const startOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000)
  if (days === 0) return `Today, ${time}`
  if (days === 1) return `Yesterday, ${time}`
  const day = date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  })
  return `${day}, ${time}`
}

type EventDetail = Record<string, unknown> | null

const minor = (detail: EventDetail, key: string) => {
  const value = detail?.[key]
  return typeof value === "number" ? value : null
}

/**
 * One line per trip event for the owner's history; cart edits while
 * shopping (LINE_CHANGED) are left out.
 */
export function describeTripEvent(
  event: { kind: string; detail: unknown },
  currencyCode: string,
): { title: string; sub?: string } | null {
  const detail =
    event.detail && typeof event.detail === "object"
      ? (event.detail as Record<string, unknown>)
      : null
  const money = (value: number) => formatShoppingMoney(value, currencyCode)
  switch (event.kind) {
    case "OPENED":
      return { title: "Trip started" }
    case "FINISHED":
      return { title: "Finished shopping" }
    case "CANCELLED":
      return { title: "Trip cancelled" }
    case "RECEIPT_CHANGED":
      return { title: "Receipt changed" }
    case "RECONCILED": {
      const receipt = minor(detail, "receiptTotalMinor")
      const difference = minor(detail, "differenceMinor")
      const changes = Array.isArray(detail?.changes) ? detail.changes.length : 0
      const parts = [
        receipt === null ? null : `Receipt ${money(receipt)}`,
        difference === null || difference === 0
          ? "no difference"
          : `${difference > 0 ? "+" : "−"}${money(Math.abs(difference))} difference`,
        changes ? `${changes} line${changes > 1 ? "s" : ""} changed` : null,
      ].filter(Boolean)
      return { title: "Receipt saved", sub: parts.join(" · ") }
    }
    case "REOPENED": {
      const previous =
        detail?.previous && typeof detail.previous === "object"
          ? (detail.previous as Record<string, unknown>)
          : null
      const receipt = minor(previous, "receiptTotalMinor")
      const reason =
        typeof detail?.reason === "string" && detail.reason
          ? detail.reason
          : null
      const parts = [
        reason ? `“${reason}”` : null,
        receipt === null ? null : `was ${money(receipt)}`,
      ].filter(Boolean)
      return {
        title: "Reopened by the owner",
        sub: parts.join(" · ") || undefined,
      }
    }
    default:
      return null
  }
}
