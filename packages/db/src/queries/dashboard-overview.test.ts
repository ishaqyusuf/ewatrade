import { afterAll, expect, test } from "bun:test"
import { PGlite } from "@electric-sql/pglite"
import type { Prisma } from "../../generated/prisma/client"
import {
  getDashboardLowStock,
  getDashboardOverviewMetrics,
} from "./dashboard-overview"
import type { DbClient } from "./types"

type OverviewInput = Parameters<typeof getDashboardOverviewMetrics>[1]
const input: OverviewInput = {
  currencyCode: "NGN",
  createdByUserId: undefined,
  monthStart: new Date("2026-10-01T00:00:00Z"),
  storeId: "store-a",
  tenantId: "tenant-a",
  todayStart: new Date("2026-10-30T00:00:00Z"),
}
const orders = [
  {
    store: "store-a",
    tenant: "tenant-a",
    actor: "a",
    at: "2026-10-30T00:00:00Z",
    total: 100,
    status: "CONFIRMED",
  },
  {
    store: "store-a",
    tenant: "tenant-a",
    actor: "a",
    at: "2026-10-29T23:59:59.999Z",
    total: 200,
    status: "DRAFT",
  },
  {
    store: "store-a",
    tenant: "tenant-a",
    actor: "b",
    at: "2026-10-30T12:00:00Z",
    total: -50,
    status: "REFUNDED",
  },
  {
    store: "store-a",
    tenant: "tenant-a",
    actor: "b",
    at: "2026-10-01T00:00:00Z",
    total: 300,
    status: "CANCELLED",
  },
  {
    store: "store-a",
    tenant: "tenant-a",
    actor: "a",
    at: "2026-09-30T23:59:59.999Z",
    total: 400,
    status: "CONFIRMED",
  },
  {
    store: "store-a",
    tenant: "tenant-a",
    actor: "a",
    at: "2026-11-01T00:00:00Z",
    total: 500,
    status: "CONFIRMED",
  },
  {
    store: "store-a",
    tenant: "tenant-a",
    actor: "a",
    at: "2026-10-30T01:00:00Z",
    total: 2000000000,
    status: "CONFIRMED",
  },
  {
    store: "store-a",
    tenant: "tenant-a",
    actor: "b",
    at: "2026-10-30T02:00:00Z",
    total: 2000000000,
    status: "CONFIRMED",
  },
  {
    store: "store-b",
    tenant: "tenant-a",
    actor: "a",
    at: "2026-10-30T00:00:00Z",
    total: 9999,
    status: "CONFIRMED",
  },
  {
    store: "store-a",
    tenant: "tenant-b",
    actor: "a",
    at: "2026-10-30T00:00:00Z",
    total: 9999,
    status: "CONFIRMED",
  },
]
const memory = await PGlite.create()
await memory.exec(`
  CREATE TABLE "CommercialOrder" ("tenantId" text, "storeId" text, "createdByUserId" text, "createdAt" timestamp, "totalMinor" integer, status text, "currencyCode" text DEFAULT 'NGN', id text, "amountPaidMinor" integer DEFAULT 0, "paymentStatus" text DEFAULT 'UNPAID');
  CREATE TABLE "CommercialOrderPayment" ("orderId" text, "tenantId" text);
`)
for (const row of orders)
  await memory.query(
    'INSERT INTO "CommercialOrder" VALUES($1,$2,$3,$4,$5,$6)',
    [row.tenant, row.store, row.actor, row.at, row.total, row.status],
  )
afterAll(() => memory.close())

const NOT_SALES = ["DRAFT", "CANCELLED"]

function expected(params: OverviewInput) {
  const own = orders.filter(
    (row) =>
      row.tenant === params.tenantId &&
      row.store === params.storeId &&
      !NOT_SALES.includes(row.status) &&
      (params.createdByUserId === undefined ||
        row.actor === params.createdByUserId),
  )
  const today = own.filter((row) => new Date(row.at) >= params.todayStart)
  const month = own.filter((row) => new Date(row.at) >= params.monthStart)
  const slots = new Map<
    number,
    { createdAt: Date; totalMinor: number; currencyCode: string; count: number }
  >()
  for (const row of today) {
    const slot = Math.floor(
      (Date.parse(row.at) - params.todayStart.getTime()) / 900_000,
    )
    if (slot >= 100) continue
    const point = slots.get(slot) ?? {
      createdAt: new Date(params.todayStart.getTime() + slot * 900_000),
      totalMinor: 0,
      currencyCode: "NGN",
      count: 0,
    }
    point.count++
    point.totalMinor += row.total
    slots.set(slot, point)
  }
  return {
    payments: null,
    salesSeries: [...slots.values()].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
    ),
    salesTodayMinor: today.reduce((total, row) => total + row.total, 0),
    ordersToday: today.length,
    salesThisMonthMinor: month.reduce((total, row) => total + row.total, 0),
    ordersThisMonth: month.length,
  }
}

function reader() {
  const calls: string[] = []
  const db = {
    $queryRaw: async (query: Prisma.Sql) => {
      calls.push("summary")
      return (await memory.query(query.text, query.values)).rows
    },
  }
  // Inert Prisma boundary: the raw port executes the real parameterized SQL
  // in disposable Postgres.
  return { calls, db: db as unknown as DbClient }
}

test("Overview numbers are one statement", async () => {
  const { calls, db } = reader()
  expect(await getDashboardOverviewMetrics(db, input)).toEqual(expected(input))
  expect(calls).toHaveLength(1)
})

test("creator scopes keep each person's own numbers and date boundaries", async () => {
  for (const actor of [undefined, "a", "b", "absent", "", "a' OR true --"]) {
    const params = { ...input, createdByUserId: actor }
    const { db, calls } = reader()
    expect(await getDashboardOverviewMetrics(db, params)).toEqual(
      expected(params),
    )
    expect(calls).toHaveLength(1)
  }
})

test("drafts and cancelled orders are not sales", async () => {
  const { db } = reader()
  const result = await getDashboardOverviewMetrics(db, input)
  // From the 30th: 100, a -50 refund, two large orders and a later 500.
  expect(result.ordersToday).toBe(5)
  expect(result.salesTodayMinor).toBe(100 - 50 + 4000000000 + 500)
  // The cancelled 300 on the 1st is left out of the month.
  expect(result.ordersThisMonth).toBe(5)
})

test("empty and foreign Store/Tenant scope returns no foreign money", async () => {
  for (const scope of [
    { storeId: "missing", tenantId: "tenant-a" },
    { storeId: "store-a", tenantId: "tenant-b" },
    { storeId: "store-a' OR true --", tenantId: "tenant-a" },
  ]) {
    const params = { ...input, ...scope }
    const { db } = reader()
    expect(await getDashboardOverviewMetrics(db, params)).toEqual(
      expected(params),
    )
  }
})

test("independent date lower bounds and integer sums remain exact", async () => {
  for (const dates of [
    { todayStart: new Date("2026-09-01"), monthStart: new Date("2026-10-30") },
    { todayStart: new Date("2026-11-02"), monthStart: new Date("2026-11-02") },
  ]) {
    const params = { ...input, ...dates }
    const { db } = reader()
    expect(await getDashboardOverviewMetrics(db, params)).toEqual(
      expected(params),
    )
  }
})

test("a failed or absent current projection propagates instead of reusing numbers", async () => {
  const { db } = reader()
  Object.assign(db, {
    $queryRaw: async () => {
      throw Error("current read failed")
    },
  })
  await expect(getDashboardOverviewMetrics(db, input)).rejects.toThrow(
    "current read failed",
  )
  Object.assign(db, { $queryRaw: async () => [] })
  await expect(getDashboardOverviewMetrics(db, input)).rejects.toThrow(
    "Overview numbers are unavailable",
  )
})

test("each call reads a current snapshot without a retained summary", async () => {
  const { db, calls } = reader()
  const before = await getDashboardOverviewMetrics(db, input)
  if (before.salesTodayMinor === null) throw Error("Expected a single currency")
  const where = '"tenantId"=$1 AND "storeId"=$2 AND "totalMinor"=100'
  try {
    await memory.query(
      `UPDATE "CommercialOrder" SET "totalMinor"=101 WHERE ${where}`,
      [input.tenantId, input.storeId],
    )
    expect((await getDashboardOverviewMetrics(db, input)).salesTodayMinor).toBe(
      before.salesTodayMinor + 1,
    )
    expect(calls).toHaveLength(2)
  } finally {
    await memory.query(
      'UPDATE "CommercialOrder" SET "totalMinor"=100 WHERE "totalMinor"=101',
      [],
    )
  }
})

test("a busy Store keeps one scoped statement and bounded samples", async () => {
  const { db, calls } = reader()
  const busy = { ...input, storeId: "busy", createdByUserId: "b" }
  await memory.query(`
    INSERT INTO "CommercialOrder"
    SELECT 'tenant-a','busy','b',timestamp '2026-10-30' + n * interval '30 seconds',125,'CONFIRMED','NGN'
    FROM generate_series(0,2879) n`)
  const summary = await getDashboardOverviewMetrics(db, busy)
  expect(calls).toHaveLength(1)
  expect(summary.ordersToday).toBe(2880)
  expect(summary.salesSeries).toHaveLength(96)
  expect(summary.salesSeries.reduce((n, p) => n + p.totalMinor, 0)).toBe(360000)
  expect(summary.salesTodayMinor).toBe(360000)
})

test("payments apply per order today, including legacy paid orders, and never combine currencies", async () => {
  await memory.exec(`
    INSERT INTO "CommercialOrder"
    SELECT 'tenant-a','money',actor,at::timestamp,amount,status,currency,id,paid,flag
    FROM (VALUES
      ('a','2026-10-30',300,'CONFIRMED','NGN','partial',125,'PARTIAL'),
      ('a','2026-10-30',100,'COMPLETED','NGN','credit',200,'PAID'),
      ('a','2026-10-30',400,'COMPLETED','NGN','legacy',0,'PAID'),
      ('a','2026-10-30',50,'CONFIRMED','NGN','reversed',0,'PAID'),
      ('a','2026-10-30',50,'REFUNDED','NGN','refund',20,'PARTIAL'),
      ('a','2026-10-30',50,'DRAFT','NGN','draft',10,'PARTIAL'),
      ('a','2026-10-30',50,'CANCELLED','NGN','cancel',10,'PARTIAL'),
      ('a','2026-10-29 23:59:59',50,'COMPLETED','USD','prev',10,'PARTIAL'),
      ('b','2026-10-30',50,'CONFIRMED','USD','foreign',10,'PARTIAL')
    ) t(actor,at,amount,status,currency,id,paid,flag);
    INSERT INTO "CommercialOrderPayment" VALUES ('reversed','tenant-a'),('legacy','tenant-b');
  `)
  const { db, calls } = reader()
  const params = { ...input, storeId: "money", showPayments: true }
  const read = (createdByUserId?: string) =>
    getDashboardOverviewMetrics(db, { ...params, createdByUserId })
  const own = await read("a")
  expect(own.salesTodayMinor).toBe(900)
  expect(own.salesThisMonthMinor).toBeNull()
  expect(own.payments).toEqual({
    receivedMinor: 625,
    dueMinor: 225,
  })
  expect(await read("b")).toMatchObject({
    payments: null,
    salesTodayMinor: null,
    salesThisMonthMinor: null,
    ordersToday: 1,
  })
  expect(await read()).toMatchObject({
    payments: null,
    salesTodayMinor: null,
    salesThisMonthMinor: null,
    ordersToday: 6,
  })
  expect((await read("missing")).payments).toEqual({
    receivedMinor: 0,
    dueMinor: 0,
  })
  expect(calls).toHaveLength(4)
})

test("stock counts use exact available units, store custody, active products and saved levels before limiting", async () => {
  await memory.exec(`
    CREATE TABLE "CatalogItem" (id text, "tenantId" text, name text, status text, kind text DEFAULT 'PRODUCT', "systemRole" text);
    CREATE TABLE "CatalogProduct" (id text, "catalogItemId" text, "lowStockLevel" numeric, usage text DEFAULT 'FOR_SALE');
    CREATE TABLE "SellableVariant" (id text, "catalogItemId" text, name text, "isDefault" boolean, status text DEFAULT 'ACTIVE');
    CREATE TABLE "InventoryUnit" (id text, "configurationVersionId" text, name text);
    CREATE TABLE "UnitConfigurationVersion" (id text,"productId" text);
    CREATE TABLE "StockBalanceSource" (id text, "productId" text, "variantId" text, "inventoryUnitId" text, "onHandQuantity" numeric, "reservedQuantity" numeric, kind text, "custodyType" text, "tenantId" text, "storeId" text);
    INSERT INTO "CatalogItem" SELECT n::text,CASE WHEN n=13 THEN 'tenant-b' ELSE 'tenant-a' END,'Rice '||n,CASE WHEN n=12 THEN 'ARCHIVED' ELSE 'ACTIVE' END FROM generate_series(1,15) n;
    INSERT INTO "CatalogProduct" SELECT id,id,CASE WHEN id IN ('1','6') THEN NULL ELSE 3 END FROM "CatalogItem";
    INSERT INTO "SellableVariant" SELECT id,id,'Small',id<>'2',CASE WHEN id='14' THEN 'ARCHIVED' ELSE 'ACTIVE' END FROM "CatalogItem";
    INSERT INTO "InventoryUnit" SELECT id,id,'kg' FROM "CatalogItem";
    INSERT INTO "UnitConfigurationVersion" SELECT id,id FROM "CatalogItem";
    INSERT INTO "StockBalanceSource"
      SELECT id,id,id,id,
        CASE id WHEN '1' THEN 1 WHEN '2' THEN 1.000000000000000001 WHEN '3' THEN 4 WHEN '4' THEN 4 WHEN '5' THEN 4.000000000000000001 WHEN '15' THEN 1 ELSE 2 END,
        1,CASE WHEN id IN ('7','15') THEN 'PACKAGED_STOCK' ELSE 'SHARED_POOL' END,
        CASE id WHEN '8' THEN 'STAFF' WHEN '9' THEN 'TRANSIT' ELSE 'STORE' END,
        CASE WHEN id='10' THEN 'tenant-b' ELSE 'tenant-a' END,
        CASE WHEN id='11' THEN 'store-b' ELSE 'store-a' END
      FROM "CatalogItem";
  `)
  const { db, calls } = reader()
  const result = await getDashboardLowStock(db, input)
  expect(result.outCount).toBe(2)
  expect(result.lowCount).toBe(3)
  expect(result.items.map((i) => [i.id, i.variant, i.available])).toEqual([
    ["1", null, "0"],
    ["15", null, "0"],
    ["2", "Small", "0.000000000000000001"],
  ])
  expect(calls).toHaveLength(1)
  expect(
    await getDashboardLowStock(db, { ...input, storeId: "missing" }),
  ).toEqual({ outCount: 0, lowCount: 0, items: [] })
})
