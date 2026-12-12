import { isCommerceOrderCreditedUnpaid } from "@/components/mobile/commerce/commerce-model"
import { calendarZone, dateKeyFormatter } from "@/lib/business-calendar"
import { formatMinorMoney } from "@ewatrade/utils"

type LedgerOrder = {
  id: string
  createdAt: Date | string
  totalMinor: number
  currencyCode: string
  balanceDueMinor: number
  status: string
}
export function ledgerMoney(
  orders: readonly LedgerOrder[],
  key: "totalMinor" | "balanceDueMinor" = "totalMinor",
) {
  const first = orders[0]
  if (!first) return "—"
  if (new Set(orders.map((order) => order.currencyCode)).size !== 1)
    return "Mixed currencies"
  return formatMinorMoney(
    orders.reduce(
      (sum, order) =>
        sum +
        (key === "balanceDueMinor" &&
        ["CANCELLED", "REFUNDED"].includes(order.status)
          ? 0
          : order[key]),
      0,
    ),
    first.currencyCode,
  ).replace(/\.00$/, "")
}
/** "Today", "Yesterday", "Tomorrow", else "8 Oct 2026". */
export function ledgerDayLabel(
  date: Date | string,
  now = new Date(),
  key = dateKeyFormatter(calendarZone()),
) {
  return labelForKey(key(date), key(now))
}

function labelForKey(value: string, current: string) {
  const day = new Date(value)
  const today = new Date(current)
  const days = Math.round((today.getTime() - day.getTime()) / 86_400_000)
  if (days === 0) return "Today"
  if (days === 1) return "Yesterday"
  if (days === -1) return "Tomorrow"
  return new Intl.DateTimeFormat(undefined, {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(day)
}

/** Where each order sits in its day's card, so rows can round the ends. */
export function ledgerDayPositions(
  orders: readonly LedgerOrder[],
  dateKey = dateKeyFormatter(calendarZone()),
) {
  const positions = new Map<string, { first: boolean; last: boolean }>()
  const keys = orders.map((order) => dateKey(order.createdAt))
  orders.forEach((order, index) => {
    const key = keys[index]
    positions.set(order.id, {
      first: keys[index - 1] !== key,
      last: keys[index + 1] !== key,
    })
  })
  return positions
}

/** "10 × Broilers", or "10 × Broilers +2 more". */
export function ledgerItemsLabel(order: {
  lines: readonly {
    quantity: string | number
    snapshot?: { catalogItemName?: string | null } | null
  }[]
}) {
  const [first, ...rest] = order.lines
  if (!first) return "No items"
  const quantity = Number(first.quantity)
  const name = first.snapshot?.catalogItemName ?? "Item"
  return `${Number.isFinite(quantity) ? quantity : first.quantity} × ${name}${rest.length ? ` +${rest.length} more` : ""}`
}

/** The fulfilment line shown under a row while work is still open. */
export function ledgerFulfillmentLine(status: string) {
  const lines: Record<
    string,
    { label: string; icon: "Package" | "Store" | "Truck" | "Clock" }
  > = {
    PENDING: { label: "Awaiting confirmation", icon: "Clock" },
    CONFIRMED: { label: "Confirmed · not fulfilled", icon: "Package" },
    FULFILLING: { label: "In fulfilment", icon: "Package" },
    READY_FOR_PICKUP: { label: "Ready for pickup", icon: "Store" },
    OUT_FOR_DELIVERY: { label: "Out for delivery", icon: "Truck" },
  }
  return lines[status] ?? null
}

export function ledgerDayHeaders(
  orders: readonly LedgerOrder[],
  dateKey = dateKeyFormatter(calendarZone()),
  today = dateKey(new Date()),
) {
  const days = new Map<string, LedgerOrder[]>()
  for (const order of orders) {
    const key = dateKey(order.createdAt)
    const group = days.get(key) ?? []
    group.push(order)
    days.set(key, group)
  }
  const headers = new Map<
    string,
    { label: string; total: string; count: number }
  >()
  for (const group of days.values()) {
    const first = group[0]
    if (!first) continue
    headers.set(first.id, {
      label: labelForKey(dateKey(first.createdAt), today),
      total: ledgerMoney(group),
      count: group.length,
    })
  }
  return headers
}
export function ledgerPayment(status: string) {
  if (status === "PAID") return { label: "Paid", tone: "ok" as const }
  if (status === "PARTIALLY_PAID")
    return { label: "Part paid", tone: "warn" as const }
  if (status === "REFUNDED")
    return { label: "Refunded", tone: "muted" as const }
  if (status === "FAILED")
    return { label: "Payment failed", tone: "danger" as const }
  if (status === "AUTHORIZED")
    return { label: "Authorized", tone: "info" as const }
  return { label: "Unpaid", tone: "danger" as const }
}
/** The payment pill for an order, "Credited" when credits took it all. */
export function ledgerOrderPayment(
  order: Parameters<typeof isCommerceOrderCreditedUnpaid>[0],
) {
  if (isCommerceOrderCreditedUnpaid(order))
    return { label: "Credited", tone: "muted" as const }
  return ledgerPayment(order.paymentStatus)
}
export function ledgerFulfillment(status: string) {
  const labels: Record<string, string> = {
    READY_FOR_PICKUP: "Ready for pickup",
    OUT_FOR_DELIVERY: "Out for delivery",
    FULFILLING: "In fulfilment",
    CONFIRMED: "Confirmed",
    COMPLETED: "Completed",
    CANCELLED: "Cancelled",
    REFUNDED: "Refunded",
    DRAFT: "Draft",
    PENDING: "Awaiting confirmation",
  }
  return labels[status] ?? "Order recorded"
}

/** "Today, 09:58" for headers and delivery rows. */
export function ledgerWhen(date: Date | string, now = new Date()) {
  const value = new Date(date)
  const time = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(value)
  return `${ledgerDayLabel(value, now)}, ${time}`
}

/** Payment chips on the Orders list and the payment statuses each covers. */
export const ORDER_PAYMENT_FILTERS = {
  any: undefined,
  unpaid: ["PENDING", "AUTHORIZED", "FAILED"],
  part_paid: ["PARTIALLY_PAID"],
  paid: ["PAID"],
  /** Unpaid or part paid; reached from the assistant's "See all", not a chip. */
  owing: ["PENDING", "AUTHORIZED", "FAILED", "PARTIALLY_PAID"],
} as const satisfies Record<string, readonly string[] | undefined>
export type OrderPaymentFilter = keyof typeof ORDER_PAYMENT_FILTERS

type OrderTotalsGroup = {
  currencyCode: string
  status: string
  paymentStatus: string
  orderCount: number
  orderValueMinor: number
  outstandingMinor: number
}

/**
 * Sums the server's exact Orders totals for a status and payment filter,
 * one entry per currency so different currencies are never added together.
 */
export function sumOrderTotals(
  groups: readonly OrderTotalsGroup[],
  filter: {
    statuses?: readonly string[]
    paymentStatuses?: readonly string[]
  } = {},
) {
  const currencies = new Map<
    string,
    { orderCount: number; orderValueMinor: number; outstandingMinor: number }
  >()
  let orderCount = 0
  for (const group of groups) {
    if (filter.statuses && !filter.statuses.includes(group.status)) continue
    if (
      filter.paymentStatuses &&
      !filter.paymentStatuses.includes(group.paymentStatus)
    )
      continue
    orderCount += group.orderCount
    const sum = currencies.get(group.currencyCode) ?? {
      orderCount: 0,
      orderValueMinor: 0,
      outstandingMinor: 0,
    }
    sum.orderCount += group.orderCount
    sum.orderValueMinor += group.orderValueMinor
    sum.outstandingMinor += group.outstandingMinor
    currencies.set(group.currencyCode, sum)
  }
  return {
    currencies: [...currencies].map(([currencyCode, sum]) => ({
      currencyCode,
      ...sum,
    })),
    orderCount,
  }
}

/** One currency's money, "Mixed currencies" across several, "—" for none. */
export function orderTotalsMoney(
  totals: ReturnType<typeof sumOrderTotals>,
  key: "orderValueMinor" | "outstandingMinor" = "orderValueMinor",
) {
  const [first, ...rest] = totals.currencies
  if (!first) return "—"
  if (rest.length) return "Mixed currencies"
  return formatMinorMoney(first[key], first.currencyCode).replace(/\.00$/, "")
}
