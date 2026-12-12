import { getOverviewPeriods } from "@/lib/dashboard-overview"
import { prisma } from "@ewatrade/db"
import {
  type DashboardOverviewMetrics,
  getDashboardOverviewMetrics,
} from "@ewatrade/db/queries"
import { Suspense } from "react"
import { money, recentSnapshot } from "./overview-recent-orders"

type Scope = {
  storeId: string
  tenantId: string
  currencyCode: string
  timeZone: string
  showPayments: boolean
  createdByUserId?: string
}

// Never extrapolate from the five-row ledger. A slow or failed ledger must
// neither delay the totals nor turn a valid summary into a numbers error.
async function SalesCurve({
  scope,
  todayStart,
  total,
  count,
  series,
}: {
  scope: Scope
  todayStart: Date
  total: number | null
  count: number
  series: DashboardOverviewMetrics["salesSeries"]
}) {
  if (total === null || count < 2 || total <= 0) return null
  // Small days can show exact order times. Busy days use only the bounded
  // aggregate and must reconcile every order, even zero-value ones.
  const busy = count > 5
  if (busy && series.reduce((n, p) => n + p.count, 0) !== count) return null
  const rows = busy
    ? null
    : await recentSnapshot(
        scope.storeId,
        scope.tenantId,
        scope.createdByUserId,
      ).catch(() => null)
  const sales = busy
    ? series
    : rows
        ?.filter(
          (row) =>
            row.createdAt >= todayStart &&
            row.status !== "DRAFT" &&
            row.status !== "CANCELLED",
        )
        .reverse()
  if (
    !sales ||
    (!busy && sales.length !== count) ||
    sales.some(
      (row) => row.currencyCode !== scope.currencyCode || row.totalMinor < 0,
    )
  )
    return null
  const first = sales[0]?.createdAt
  const last = sales[sales.length - 1]?.createdAt
  if (!first || !last) return null
  const duration = last.getTime() - first.getTime()
  if (duration < 60000) return null
  let sum = 0
  const steps = sales
    .map((row) => {
      sum += row.totalMinor
      return `H${((row.createdAt.getTime() - first.getTime()) / duration) * 400} V${100 - (sum / total) * 100}`
    })
    .join(" ")
  if (sum !== total) return null
  const clock = new Intl.DateTimeFormat("en-NG", {
    timeZone: scope.timeZone,
    hour: "numeric",
    minute: "2-digit",
  })
  return (
    <div
      aria-hidden="true"
      className="peer/curve hidden min-w-[240px] flex-1 text-[var(--link)] sm:block"
    >
      <svg
        viewBox="-5 -10 420 120"
        preserveAspectRatio="none"
        className="h-28 w-full"
      >
        <title>
          {busy
            ? "Today’s cumulative sales by quarter hour"
            : "Today’s cumulative sales"}
        </title>
        <defs>
          <linearGradient id="sales-fill" x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".2" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path
          d="M0 0H410 M0 33H410 M0 66H410 M0 100H410"
          stroke="var(--border)"
          strokeDasharray="3 3"
        />
        <path d={`M0 100 ${steps} V100 Z`} fill="url(#sales-fill)" />
        <path
          d={`M0 100 ${steps}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        <circle
          cx="400"
          cy="0"
          r="5"
          fill="currentColor"
          stroke="var(--background)"
          strokeWidth="2"
        />
      </svg>
      <div className="flex justify-between text-[12px] font-medium text-muted-foreground">
        <span>{clock.format(first)}</span>
        <span>{clock.format(last)}</span>
      </div>
    </div>
  )
}

export async function OverviewMetrics(scope: Scope) {
  const { storeId, tenantId, currencyCode, timeZone, createdByUserId } = scope
  const periods = getOverviewPeriods(timeZone)
  const summary = await getDashboardOverviewMetrics(prisma, {
    createdByUserId,
    storeId,
    tenantId,
    currencyCode,
    showPayments: scope.showPayments,
    ...periods,
  })
  // A cashier or operator scoped to their own sales sees only their numbers.
  const own = createdByUserId !== undefined
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-8 gap-y-5 border-b border-border [overflow-wrap:anywhere] sm:pt-1">
      <dl className="min-w-0 pb-2">
        <dt className="text-sm font-medium text-muted-foreground">
          {own ? "Your sales today" : "Sales today"}
        </dt>
        <dd className="mt-1 text-[38px] leading-tight font-bold tracking-[-0.055em] sm:text-[46px]">
          {summary.salesTodayMinor === null ? (
            <span className="block text-sm tracking-normal">
              View currencies in Sales
            </span>
          ) : (
            money(summary.salesTodayMinor, currencyCode)
          )}
        </dd>
        <dt className="sr-only">
          {own ? "Your orders today" : "Orders today"}
        </dt>
        <dd className="mt-2 text-xs font-bold text-[var(--link)]">
          {summary.ordersToday.toLocaleString("en-NG")}{" "}
          {summary.ordersToday === 1 ? "order" : "orders"}
        </dd>
      </dl>
      <Suspense fallback={null}>
        <SalesCurve
          scope={scope}
          todayStart={periods.todayStart}
          total={summary.salesTodayMinor}
          count={summary.ordersToday}
          series={summary.salesSeries}
        />
      </Suspense>
      <dl
        className={
          scope.showPayments
            ? "grid min-w-0 basis-full grid-cols-2 gap-4 border-t border-border py-5 md:grid-cols-4 tabular-nums"
            : "grid min-w-0 grow basis-full grid-cols-2 gap-4 border-t border-border py-5 sm:ml-auto sm:basis-72 sm:text-right sm:border-t-0 sm:peer-[:has(svg)]/curve:basis-full sm:peer-[:has(svg)]/curve:border-t"
        }
      >
        {scope.showPayments &&
          (summary.payments ? (
            <>
              <div>
                <dt className="text-xs font-medium text-muted-foreground">
                  Paid on today’s orders
                </dt>
                <dd className="mt-1 text-xl font-bold tracking-tight">
                  {money(summary.payments.receivedMinor, currencyCode)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-muted-foreground">
                  Still owed<span className="sr-only"> on today’s orders</span>
                </dt>
                <dd className="mt-1 text-xl font-bold tracking-tight">
                  {money(summary.payments.dueMinor, currencyCode)}
                </dd>
              </div>
            </>
          ) : (
            <div className="col-span-2 text-sm text-muted-foreground">
              <dt>Today’s payments</dt>
              <dd>View individual currencies in Sales.</dd>
            </div>
          ))}
        <div>
          <dt className="text-xs font-medium text-muted-foreground">
            {own ? "Your sales this month" : "Sales this month"}
          </dt>
          <dd className="mt-1 text-xl font-bold tracking-tight">
            {summary.salesThisMonthMinor === null ? (
              <span className="block text-sm tracking-normal">
                View currencies in Sales
              </span>
            ) : (
              money(summary.salesThisMonthMinor, currencyCode)
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-muted-foreground">
            {own ? "Your orders this month" : "Orders this month"}
          </dt>
          <dd className="mt-1 text-xl font-bold tracking-tight">
            {summary.ordersThisMonth.toLocaleString("en-NG")}
          </dd>
        </div>
      </dl>
    </div>
  )
}

export function OverviewMetricsSkeleton() {
  return (
    <output
      aria-label="Loading numbers"
      className="block h-40 animate-pulse rounded-xl bg-muted"
    />
  )
}
