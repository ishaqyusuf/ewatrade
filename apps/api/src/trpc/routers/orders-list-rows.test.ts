import { expect, test } from "bun:test"
import { type TRPCContext, createCallerFactory } from "../init"
import { ordersRouter } from "./orders"

type Args = {
  where: Record<string, unknown>
  select?: unknown
  include?: unknown
}

function fixture(role: string, visibility = "OWN_SALES") {
  const reads: Args[] = []
  const row = {
    _count: { payments: 0 },
    amountPaidMinor: 0,
    createdAt: new Date("2026-11-30T09:00:00Z"),
    currencyCode: "NGN",
    customerId: null,
    customerName: "Ada",
    customerPhone: null,
    id: "order-1",
    lines: [
      {
        id: "line-1",
        kind: "PRODUCT_UNIT",
        quantity: { toString: () => "2" },
        snapshot: {
          catalogItemName: "Eggs",
          customLineRole: null,
          inventoryUnitName: "Crate",
          note: null,
          variantName: "Default",
        },
      },
    ],
    orderNumber: "S-1",
    paymentStatus: "PAID",
    status: "COMPLETED",
    storeId: "store-a",
    totalMinor: 5000,
  }
  const db = {
    store: {
      findFirst: async () => ({ salesRepOrderVisibility: visibility }),
    },
    commercialOrder: {
      fields: { totalMinor: "field:totalMinor" },
      findMany: async (args: Args) => {
        reads.push(args)
        return args.select ? [row] : []
      },
      count: async () => 1,
    },
    user: { findMany: async () => [] },
    membership: { findMany: async () => [] },
    retailOpsStaffProfile: { findMany: async () => [] },
  }
  const ctx = {
    db,
    requestId: "list-rows-test",
    session: {
      session: { id: "session", token: "test" },
      user: { id: "rep-a" },
    },
    tenantContext: {
      tenant: {
        id: "tenant-a",
        currencyCode: "NGN",
        retailOpsPlanId: "growth",
        qaPurgeStartedAt: null,
      },
      membership: { id: "membership", role },
      activeStore: { id: "store-a" },
      stores: [{ id: "store-a" }, { id: "store-b" }],
    },
  }
  return {
    caller: createCallerFactory(ordersRouter)(ctx as unknown as TRPCContext),
    reads,
  }
}

test("listRows filters exactly like listPage and selects no order graph", async () => {
  const input = {
    paymentStatuses: ["PENDING" as const],
    query: "ada",
    sort: { field: "total" as const, direction: "desc" as const },
  }
  const f = fixture("CASHIER")
  await f.caller.listPage(input)
  await f.caller.listRows(input)
  const [page, rows] = f.reads
  expect(rows?.where).toEqual(page?.where as Record<string, unknown>)
  expect(rows?.where).toMatchObject({
    createdByUserId: "rep-a",
    storeId: "store-a",
  })
  expect(page?.include).toBeDefined()
  expect(rows?.include).toBeUndefined()
  const selected = JSON.stringify(rows?.select)
  for (const heavy of [
    'payments":{',
    "productFulfillments",
    "productReturns",
    "stockReservation",
  ])
    expect(selected).not.toContain(heavy)
})

test("listRows returns the Sales list row shape", async () => {
  const result = await fixture("OWNER").caller.listRows({})
  expect(result.totalCount).toBe(1)
  expect(result.items).toEqual([
    {
      amountPaidMinor: 5000,
      balanceDueMinor: 0,
      createdAt: new Date("2026-11-30T09:00:00Z"),
      currencyCode: "NGN",
      customerId: null,
      customerName: "Ada",
      customerPhone: null,
      id: "order-1",
      lines: [
        {
          customLine: null,
          id: "line-1",
          kind: "product",
          quantity: "2",
          snapshot: {
            catalogItemName: "Eggs",
            inventoryUnitName: "Crate",
            variantName: "Default",
          },
        },
      ],
      orderNumber: "S-1",
      paymentStatus: "PAID",
      status: "COMPLETED",
      storeId: "store-a",
      totalMinor: 5000,
    },
  ])
})

test("listRows refuses roles that cannot operate orders", async () => {
  await expect(fixture("MEMBER").caller.listRows({})).rejects.toMatchObject({
    code: "FORBIDDEN",
  })
})
