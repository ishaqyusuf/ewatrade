import { expect, test } from "bun:test"
import type { Prisma, PrismaClient } from "../../generated/prisma/client"
import {
  commercialPaymentListWhere,
  getCommercialPaymentTotals,
} from "./commercial-payment-totals"

function fixture(byCurrency: Record<string, Array<[string, number, number]>>) {
  const aggregates: Prisma.Sql[] = []
  const db = {
    $queryRaw: async (query: Prisma.Sql) => {
      aggregates.push(query)
      return Object.entries(byCurrency).flatMap(([currencyCode, rows]) =>
        rows.map(([method, amount, count]) => ({
          currencyCode,
          method,
          amountMinor: BigInt(amount),
          count: BigInt(count),
        })),
      )
    },
    user: {
      findMany: async () => [{ id: "cashier-ada" }],
    },
  }
  return { db: db as unknown as PrismaClient, aggregates }
}

test("totals split by currency and method and skip currencies with no payments", async () => {
  const state = fixture({
    GHS: [],
    NGN: [
      ["BANK_TRANSFER", 70_000, 2],
      ["CASH", 30_000, 3],
    ],
    USD: [["CARD", 2_500, 1]],
  })
  expect(
    await getCommercialPaymentTotals(state.db, { tenantId: "tenant" }),
  ).toEqual({
    currencyTotals: [
      {
        byMethod: [
          { amountMinor: 70_000, count: 2, method: "BANK_TRANSFER" },
          { amountMinor: 30_000, count: 3, method: "CASH" },
        ],
        currencyCode: "NGN",
        totalAmountMinor: 100_000,
        totalCount: 5,
      },
      {
        byMethod: [{ amountMinor: 2_500, count: 1, method: "CARD" }],
        currencyCode: "USD",
        totalAmountMinor: 2_500,
        totalCount: 1,
      },
    ],
    totalCount: 6,
  })
})

test("dates, methods, search and Order scope reach every totals read", async () => {
  const state = fixture({ NGN: [] })
  const recordedAfter = new Date("2026-11-02T00:00:00.000Z")
  const recordedBefore = new Date("2026-11-03T00:00:00.000Z")
  await getCommercialPaymentTotals(state.db, {
    createdByUserId: "rep",
    methods: ["cash", "pos", "cash"],
    query: "ada",
    recordedAfter,
    recordedBefore,
    storeId: "store",
    tenantId: "tenant",
  })
  expect(state.aggregates).toHaveLength(1)
  const [statement] = state.aggregates
  expect(statement?.sql).toContain('p."tenantId" = ? AND o."tenantId" = ?')
  expect(statement?.sql).toContain('o."createdByUserId" = ?')
  expect(statement?.sql).toContain('o."storeId" = ?')
  expect(statement?.sql).toContain('p."recordedAt" >= ? AND p."recordedAt" < ?')
  expect(statement?.sql).toContain('p."recordedByUserId" IN (?)')
  expect(statement?.values).toEqual([
    "tenant",
    "tenant",
    "CASH",
    "POS",
    "store",
    "rep",
    recordedAfter,
    recordedBefore,
    "%ada%",
    "%ada%",
    "%ada%",
    "%ada%",
    "%ada%",
    "cashier-ada",
  ])
})

test("without a method filter, customer-credit settlements stay out", async () => {
  const where = await commercialPaymentListWhere(fixture({}).db, {
    tenantId: "tenant",
  })
  expect(where).toMatchObject({
    method: { not: "CUSTOMER_CREDIT" },
    type: "PAYMENT",
  })
  expect(where).not.toHaveProperty("recordedAt")
  expect(where).not.toHaveProperty("OR")
})

test("searching part of 'Walk-in customer' finds orders without a customer", async () => {
  const db = fixture({}).db
  const orderMatch = (where: Record<string, unknown>) =>
    (
      (where.OR as Array<Record<string, unknown>>).find(
        (part) => "order" in part,
      )?.order as { is: { OR: unknown[] } }
    ).is.OR
  const walk = await commercialPaymentListWhere(db, {
    query: " Walk ",
    tenantId: "tenant",
  })
  expect(orderMatch(walk)).toContainEqual({ customerName: null })
  expect(orderMatch(walk)).toContainEqual({ customerName: "" })
  const other = await commercialPaymentListWhere(db, {
    query: "Ada",
    tenantId: "tenant",
  })
  expect(orderMatch(other)).not.toContainEqual({ customerName: null })
})
