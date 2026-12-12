import { Prisma } from "../../generated/prisma/client"
import type { DbClient } from "./types"

type OverviewInput = {
  createdByUserId?: string
  monthStart: Date
  storeId: string
  tenantId: string
  todayStart: Date
}

export type DashboardOverviewMetrics = {
  salesTodayMinor: number
  ordersToday: number
  salesThisMonthMinor: number
  ordersThisMonth: number
  salesSeries: Array<{
    createdAt: Date
    totalMinor: number
    currencyCode: string
    count: number
  }>
}

/**
 * The Overview's sales numbers for one Store in one statement: today and this
 * month (bounds come from the business's time zone). Drafts and cancelled
 * orders are not sales.
 */
export async function getDashboardOverviewMetrics(
  db: DbClient,
  input: OverviewInput,
): Promise<DashboardOverviewMetrics> {
  const creator =
    input.createdByUserId === undefined
      ? Prisma.empty
      : Prisma.sql`AND o."createdByUserId" = ${input.createdByUserId}`
  // Aggregate in the same scoped read. Earlier days share a single group.
  // Even a 25-hour business day produces at most 100 quarter-hour samples.
  // Keep timestamp math in UTC (the database stores UTC without a zone).
  const [summary] = await db.$queryRaw<
    Array<{
      salesTodayMinor: bigint
      ordersToday: bigint
      salesThisMonthMinor: bigint
      ordersThisMonth: bigint
      salesSeries: Array<[number, string, string, number]> | null
    }>
  >(Prisma.sql`
    WITH periods AS (
      SELECT CASE WHEN o."createdAt" < ${input.todayStart} THEN -1
        ELSE LEAST(100, FLOOR(EXTRACT(EPOCH FROM
          (o."createdAt" - (${input.todayStart}::timestamptz AT TIME ZONE 'UTC'))) / 900)::int)
        END AS slot,
        SUM(o."totalMinor") AS amount, COUNT(*) AS orders,
        SUM(o."totalMinor") FILTER (WHERE o."createdAt" >= ${input.monthStart}) AS month_amount,
        COUNT(*) FILTER (WHERE o."createdAt" >= ${input.monthStart}) AS month_count,
        CASE WHEN MIN(o."currencyCode") = MAX(o."currencyCode") THEN MIN(o."currencyCode") ELSE '' END AS currency
    FROM "CommercialOrder" o
    WHERE o."tenantId" = ${input.tenantId} AND o."storeId" = ${input.storeId}
      ${creator}
      AND o."createdAt" >= ${input.monthStart < input.todayStart ? input.monthStart : input.todayStart}
      AND o."status"::text NOT IN ('DRAFT', 'CANCELLED')
      GROUP BY 1
    )
    SELECT
      COALESCE(SUM(amount) FILTER (WHERE slot >= 0), 0)::bigint AS "salesTodayMinor",
      COALESCE(SUM(orders) FILTER (WHERE slot >= 0), 0)::bigint AS "ordersToday",
      COALESCE(SUM(month_amount), 0)::bigint AS "salesThisMonthMinor",
      COALESCE(SUM(month_count), 0)::bigint AS "ordersThisMonth",
      JSONB_AGG(JSONB_BUILD_ARRAY(slot, amount::text, currency, orders) ORDER BY slot)
        FILTER (WHERE slot BETWEEN 0 AND 99) AS "salesSeries"
    FROM periods
  `)
  if (!summary) throw new Error("Overview numbers are unavailable.")
  return {
    salesTodayMinor: Number(summary.salesTodayMinor),
    ordersToday: Number(summary.ordersToday),
    salesThisMonthMinor: Number(summary.salesThisMonthMinor),
    ordersThisMonth: Number(summary.ordersThisMonth),
    salesSeries: (summary.salesSeries ?? []).map(
      ([slot, amount, currencyCode, count]) => ({
        createdAt: new Date(input.todayStart.getTime() + slot * 900_000),
        totalMinor: Number(amount),
        currencyCode,
        count,
      }),
    ),
  }
}

export function getDashboardRecentOrders(
  db: DbClient,
  input: { storeId: string; tenantId?: string; createdByUserId?: string },
) {
  return db.commercialOrder.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      createdAt: true,
      currencyCode: true,
      customerName: true,
      orderNumber: true,
      status: true,
      totalMinor: true,
    },
    take: 5,
    where: {
      storeId: input.storeId,
      tenantId: input.tenantId,
      createdByUserId: input.createdByUserId,
    },
  })
}
