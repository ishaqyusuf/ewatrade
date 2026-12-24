import { expect, test } from "bun:test"
import {
  type StorefrontSalesOrderRow,
  getStorefrontAnalyticsSalesReport,
  summarizeStorefrontSales,
} from "./storefront-analytics-sales"

const window = {
  from: new Date("2026-12-23T00:00:00.000Z"),
  before: new Date("2026-12-24T00:00:00.000Z"),
  previousFrom: new Date("2026-12-22T00:00:00.000Z"),
  previousBefore: new Date("2026-12-23T00:00:00.000Z"),
  timeZone: "Africa/Lagos",
}

function makeOrder(
  overrides: Partial<StorefrontSalesOrderRow>,
): StorefrontSalesOrderRow {
  return {
    id: "ord-1",
    storeId: "store-a",
    currencyCode: "NGN",
    status: "CONFIRMED",
    totalMinor: 1080000,
    subtotalMinor: 1080000,
    discountMinor: 0,
    taxMinor: 0,
    serviceChargeMinor: 0,
    createdAt: new Date("2026-12-23T10:00:00.000Z"),
    lines: [
      {
        id: "line-1",
        kind: "PRODUCT_UNIT",
        offeringId: "off-eggs",
        quantity: "2",
        totalMinor: 1080000,
        offering: { catalogItemId: "item-eggs", name: "Current Eggs Name" },
        snapshot: {
          catalogItemId: "item-eggs",
          catalogItemName: "Farm eggs (archived snapshot)",
          variantId: "var-tray",
          variantName: "Tray of 30",
          offeringName: "Farm eggs · Tray of 30",
          inventoryUnitName: "tray",
          currencyCode: "NGN",
        },
      },
    ],
    ...overrides,
  }
}

test("reconciles multi-store linked orders without join inflation, excludes draft/cancelled/refunded, and separates incompatible units", () => {
  const order1 = makeOrder({
    id: "ord-1",
    storeId: "store-a",
    totalMinor: 1130000, // includes 50,000 delivery/service charge above 1,080,000 line sum
    serviceChargeMinor: 50000,
  })
  const order2 = makeOrder({
    id: "ord-2",
    storeId: "store-b",
    totalMinor: 250000,
    subtotalMinor: 300000,
    discountMinor: 50000,
    lines: [
      {
        id: "line-2a",
        kind: "PRODUCT_UNIT",
        offeringId: "off-rice",
        quantity: "1.5",
        totalMinor: 300000,
        offering: { catalogItemId: "item-rice", name: "Ofada rice" },
        snapshot: {
          catalogItemId: "item-rice",
          catalogItemName: "Ofada rice",
          variantId: "var-kg",
          variantName: "Per kg",
          offeringName: "Ofada rice",
          inventoryUnitName: "kg",
          currencyCode: "NGN",
        },
      },
    ],
  })
  const excludedCancelled = makeOrder({ id: "ord-3", status: "CANCELLED" })
  const excludedRefunded = makeOrder({ id: "ord-4", status: "REFUNDED" })
  const excludedDraft = makeOrder({ id: "ord-5", status: "DRAFT" })

  const result = summarizeStorefrontSales({
    // Duplicate order1 tests idempotency
    currentOrders: [
      order1,
      order1,
      order2,
      excludedCancelled,
      excludedRefunded,
      excludedDraft,
    ],
    previousOrders: [makeOrder({ id: "ord-prev", totalMinor: 540000 })],
    submittedRequestCount: 5,
    previousSubmittedRequestCount: 2,
    window,
  })

  expect(result.totals.orderCount).toBe(2)
  expect(result.totals.previousOrderCount).toBe(1)
  expect(result.totals.distinctProductsSold).toBe(2)
  expect(result.requests.submittedCount).toBe(5)
  expect(result.requests.previousSubmittedCount).toBe(2)

  // Order total is 1,130,000 + 250,000 = 1,380,000; line total is 1,080,000 + 300,000 = 1,380,000
  expect(result.totals.currencies).toEqual([
    {
      currencyCode: "NGN",
      orderCount: 2,
      orderValueMinor: 1380000,
      lineValueMinor: 1380000,
      adjustmentMinor: 0,
      previousOrderCount: 1,
      previousOrderValueMinor: 540000,
    },
  ])

  // Incompatible units (tray vs kg) stay separate
  expect(result.totals.unitsByUnit).toEqual([
    { unitLabel: "tray", quantity: "2" },
    { unitLabel: "kg", quantity: "1.5" },
  ])

  // Order-time snapshot label preserved for archived product
  expect(result.products.items[0]?.name).toBe("Farm eggs (archived snapshot)")
  expect(result.products.totalCount).toBe(2)
  expect(result.products.nextCursor).toBeNull()
})

test("supports stable cursor pagination over full product set", () => {
  const orders = [
    makeOrder({
      id: "ord-a",
      lines: [
        {
          id: "l1",
          kind: "PRODUCT_UNIT",
          offeringId: "o1",
          quantity: "10",
          totalMinor: 1000,
          offering: { catalogItemId: "c1", name: "Item 1" },
          snapshot: null,
        },
        {
          id: "l2",
          kind: "PRODUCT_UNIT",
          offeringId: "o2",
          quantity: "5",
          totalMinor: 2000,
          offering: { catalogItemId: "c2", name: "Item 2" },
          snapshot: null,
        },
        {
          id: "l3",
          kind: "PRODUCT_UNIT",
          offeringId: "o3",
          quantity: "1",
          totalMinor: 500,
          offering: { catalogItemId: "c3", name: "Item 3" },
          snapshot: null,
        },
      ],
    }),
  ]

  const page1 = summarizeStorefrontSales({
    currentOrders: orders,
    previousOrders: [],
    submittedRequestCount: 1,
    previousSubmittedRequestCount: 0,
    window,
    limit: 2,
  })
  expect(page1.products.items.map((p) => p.catalogItemId)).toEqual(["c1", "c2"])
  expect(page1.products.totalCount).toBe(3)
  expect(page1.products.nextCursor).toBe(page1.products.items[1]?.key ?? null)

  const page2 = summarizeStorefrontSales({
    currentOrders: orders,
    previousOrders: [],
    submittedRequestCount: 1,
    previousSubmittedRequestCount: 0,
    window,
    limit: 2,
    cursor: page1.products.nextCursor,
  })
  expect(page2.products.items.map((p) => p.catalogItemId)).toEqual(["c3"])
  expect(page2.products.nextCursor).toBeNull()
})

test("one and twenty orders use the same four scoped Prisma calls", async () => {
  for (const size of [1, 20]) {
    const calls: unknown[] = []
    const db = {
      commercialOrder: {
        findMany: async (args: unknown) => {
          calls.push(args)
          expect(args).toMatchObject({
            where: {
              tenantId: "a",
              storefrontOrderRequest: { is: { tenantId: "a" } },
            },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            take: expect.any(Number),
          })
          return Array.from({ length: size }, (_, i) =>
            makeOrder({ id: String(i) }),
          )
        },
      },
      storefrontOrderRequest: {
        count: async (args: unknown) => {
          calls.push(args)
          expect(args).toMatchObject({ where: { tenantId: "a" } })
          return size
        },
      },
    }
    const result = await getStorefrontAnalyticsSalesReport(
      db as unknown as Parameters<typeof getStorefrontAnalyticsSalesReport>[0],
      { ...window, tenantId: "a" },
    )
    expect(calls).toHaveLength(4)
    expect(result.totals.orderCount).toBe(size)
  }
})
