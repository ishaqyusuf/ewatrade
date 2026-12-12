import { Prisma } from "../../generated/prisma/client"
import type { DbClient } from "./types"

type OverviewInput = {
  createdByUserId?: string
  currencyCode: string
  showPayments?: boolean
  monthStart: Date
  storeId: string
  tenantId: string
  todayStart: Date
}

export type DashboardOverviewMetrics = {
  payments: { receivedMinor: number; dueMinor: number } | null
  salesTodayMinor: number | null
  ordersToday: number
  salesThisMonthMinor: number | null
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
  // Only owner views request payments. Limit the legacy paid-order fallback
  // to today's sales, and cap payments per order so credits cannot hide debt.
  const payments = input.showPayments
    ? Prisma.sql`
      SUM(GREATEST(0, o."totalMinor")) FILTER (
        WHERE o."createdAt" >= ${input.todayStart} AND o.status <> 'REFUNDED'
      ) AS payable,
      SUM(CASE WHEN o."amountPaidMinor" = 0 AND o."paymentStatus" = 'PAID'
        AND (
          SELECT 1 FROM "CommercialOrderPayment" p
          WHERE p."orderId" = o.id AND p."tenantId" = o."tenantId"
          LIMIT 1
        ) IS NULL THEN 0
        ELSE GREATEST(0, o."totalMinor" - GREATEST(0, o."amountPaidMinor")) END)
        FILTER (WHERE o."createdAt" >= ${input.todayStart} AND o.status <> 'REFUNDED') AS due,`
    : Prisma.empty
  const paymentTotals = input.showPayments
    ? Prisma.sql`
      COALESCE(SUM(payable - due), 0)::bigint AS "receivedMinor",
      COALESCE(SUM(due), 0)::bigint AS "dueMinor",`
    : Prisma.empty
  // Aggregate in the same scoped read. Earlier days share a single group.
  // Even a 25-hour business day produces at most 100 quarter-hour samples.
  // Keep timestamp math in UTC (the database stores UTC without a zone).
  const [summary] = await db.$queryRaw<
    Array<{
      sameCurrency: boolean
      sameMonthCurrency: boolean
      receivedMinor: bigint
      dueMinor: bigint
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
        ${payments}
        BOOL_AND(o."currencyCode" = ${input.currencyCode}) FILTER (WHERE o."createdAt" >= ${input.monthStart}) AS month_matches,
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
      ${paymentTotals}
      COALESCE(BOOL_AND(currency = ${input.currencyCode}) FILTER (WHERE slot >= 0), true) AS "sameCurrency",
      COALESCE(BOOL_AND(month_matches), true) AS "sameMonthCurrency",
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
    payments:
      input.showPayments && summary.sameCurrency
        ? {
            receivedMinor: Number(summary.receivedMinor),
            dueMinor: Number(summary.dueMinor),
          }
        : null,
    salesTodayMinor: summary.sameCurrency
      ? Number(summary.salesTodayMinor)
      : null,
    ordersToday: Number(summary.ordersToday),
    salesThisMonthMinor: summary.sameMonthCurrency
      ? Number(summary.salesThisMonthMinor)
      : null,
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

type StockAlert = {
  id: string
  name: string
  variant: string | null
  unit: string
  available: string
  out: boolean
}

/** Count store-held stock lines before limiting the urgent preview. */
export async function getDashboardLowStock(
  db: DbClient,
  input: { storeId: string; tenantId: string },
) {
  const rows = await db.$queryRaw<
    Array<StockAlert & { outCount: bigint; lowCount: bigint }>
  >(Prisma.sql`
    WITH stock AS (
      SELECT b.id, i.name, CASE WHEN NOT v."isDefault" THEN v.name END AS variant,
        u.name AS unit, b.kind, p."lowStockLevel" AS level,
        b."onHandQuantity" - b."reservedQuantity" AS available
      FROM "StockBalanceSource" b
      JOIN "CatalogProduct" p ON p.id = b."productId"
      JOIN "CatalogItem" i ON i.id = p."catalogItemId" AND i."tenantId" = b."tenantId"
      JOIN "SellableVariant" v ON v.id = b."variantId" AND v."catalogItemId" = i.id
      JOIN "InventoryUnit" u ON u.id = b."inventoryUnitId"
      JOIN "UnitConfigurationVersion" c ON c.id = u."configurationVersionId" AND c."productId" = p.id
      WHERE b."tenantId" = ${input.tenantId} AND b."storeId" = ${input.storeId}
        AND b."custodyType" = 'STORE' AND i.kind = 'PRODUCT' AND i."systemRole" IS NULL
        AND i.status = 'ACTIVE' AND v.status = 'ACTIVE' AND p.usage IN ('FOR_SALE', 'BOTH')
    )
    SELECT id, name, variant, unit, trim_scale(available)::text AS available,
      available <= 0 AS out,
      COUNT(*) FILTER (WHERE available <= 0) OVER () AS "outCount",
      COUNT(*) FILTER (WHERE available > 0) OVER () AS "lowCount"
    FROM stock
    WHERE available <= 0 OR (kind = 'SHARED_POOL' AND available <= level)
    ORDER BY stock.available, name, id
    LIMIT 3
  `)
  return {
    outCount: Number(rows[0]?.outCount ?? 0),
    lowCount: Number(rows[0]?.lowCount ?? 0),
    items: rows.map(({ id, name, variant, unit, available, out }) => ({
      id,
      name,
      variant,
      unit,
      available,
      out,
    })),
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
