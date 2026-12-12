import { orderStatusPill } from "@/components/orders/order-status"
import { prisma } from "@ewatrade/db"
import { getDashboardRecentOrders } from "@ewatrade/db/queries"
import Link from "next/link"
import { cache } from "react"

/** Whole naira without ".00"; kobo only when there is some. */
export function money(value: number, currencyCode: string) {
  return new Intl.NumberFormat("en-NG", {
    currency: currencyCode,
    style: "currency",
    minimumFractionDigits: value % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value / 100)
}

function dayKey(value: Date, timeZone: string) {
  return value.toLocaleDateString("en-CA", { timeZone })
}

/** "10:42", "Yesterday, 16:20", else "18 Oct, 09:40". */
function when(value: Date, timeZone: string, now = new Date()) {
  const time = value.toLocaleTimeString("en-NG", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  })
  const day = dayKey(value, timeZone)
  if (day === dayKey(now, timeZone)) return time
  const yesterday = new Date(now.getTime() - 86_400_000)
  if (day === dayKey(yesterday, timeZone)) return `Yesterday, ${time}`
  return `${value.toLocaleDateString("en-NG", { timeZone, day: "numeric", month: "short" })}, ${time}`
}

// The chart and ledger share one scoped read within this server render.
export const recentSnapshot = cache(
  async (storeId: string, tenantId: string, createdByUserId?: string) =>
    getDashboardRecentOrders(prisma, { storeId, tenantId, createdByUserId }),
)

const columns = "sm:grid-cols-[13fr_32fr_16fr_19fr_20fr]"
const tones = {
  amber: "text-warning-foreground",
  green: "text-success-foreground",
  blue: "text-info-foreground",
  red: "text-danger-foreground",
  muted: "text-muted-foreground",
}
export async function OverviewRecentOrders({
  storeId,
  tenantId,
  createdByUserId,
  timeZone,
}: {
  storeId: string
  tenantId: string
  createdByUserId?: string
  timeZone: string
}) {
  const recentOrders = await recentSnapshot(storeId, tenantId, createdByUserId)
  if (!recentOrders.length)
    return (
      <p className="px-4 py-10 text-center text-muted-foreground">
        No orders yet.
      </p>
    )
  return (
    <div>
      <div
        aria-hidden="true"
        className={`hidden min-h-10 items-center gap-2 border-b border-border text-[13px] font-medium text-muted-foreground sm:grid ${columns}`}
      >
        <span>Order</span>
        <span>Customer</span>
        <span>Time</span>
        <span>Status</span>
        <span className="text-right">Total</span>
      </div>
      <ul>
        {recentOrders.map((order) => {
          const status = orderStatusPill(order.status)
          const initials = order.customerName
            ?.trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((part) => part[0])
            .join("")
            .toUpperCase()
          return (
            <li
              key={order.id}
              className="border-b border-border last:border-b-0"
            >
              <Link
                href={`/?orderSheet=details&orderId=${encodeURIComponent(order.id)}`}
                className={`grid min-h-[63px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 py-3 text-xs font-medium [overflow-wrap:anywhere] hover:bg-[var(--hover)] ${columns}`}
              >
                <span className="font-bold">{order.orderNumber}</span>
                <span className="row-start-2 flex min-w-0 items-center gap-2.5 sm:row-start-auto">
                  <span
                    aria-hidden="true"
                    className="hidden size-8 shrink-0 place-items-center rounded-full bg-accent text-[12px] font-bold text-accent-foreground sm:grid"
                  >
                    {initials || "–"}
                  </span>
                  <span className="truncate">
                    {order.customerName || "Walk-in customer"}
                  </span>
                </span>
                <time
                  className="row-start-3 text-muted-foreground sm:row-start-auto sm:text-foreground"
                  dateTime={order.createdAt.toISOString()}
                >
                  {when(order.createdAt, timeZone)}
                </time>
                <span
                  className={`col-start-2 row-start-2 flex items-center justify-end gap-1.5 font-semibold sm:col-start-auto sm:row-start-auto sm:justify-start ${tones[status.tone]}`}
                >
                  <span
                    aria-hidden="true"
                    className="size-1.5 shrink-0 rounded-full bg-current"
                  />
                  {status.label}
                </span>
                <span className="col-start-2 row-start-1 text-right font-bold tabular-nums sm:col-start-auto sm:row-start-auto">
                  {money(order.totalMinor, order.currencyCode)}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
