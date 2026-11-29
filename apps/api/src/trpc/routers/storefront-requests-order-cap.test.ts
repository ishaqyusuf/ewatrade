import { expect, mock, test } from "bun:test"

// Only the confirm writer is stood in for (to reach the monthly cap without a
// database); the plan reader and the router's error mapping are real.
const actual = await import("@ewatrade/db/queries")
mock.module("@ewatrade/db/queries", () => ({
  ...actual,
  confirmStorefrontOrderRequest: async () => {
    throw new actual.RetailOpsSubscriptionError(
      "ENTITLEMENT_LIMIT_REACHED",
      "Free includes 50 orders a month. Upgrade your plan to record more orders this month.",
      { isAtLimit: true, key: "ordersPerMonth", limit: 50, used: 50 },
    )
  },
}))

const { createCallerFactory, createTRPCRouter } = await import("../init")
const { storefrontRequestsRouter } = await import("./storefront-requests")

const router = createTRPCRouter({
  storefrontRequests: storefrontRequestsRouter,
})

function caller(input: { free: boolean; orders: number }) {
  const tenant = {
    createdAt: new Date("2026-07-01T08:00:00.000Z"),
    id: "tenant",
    metadata: input.free
      ? { retailOps: { subscription: { planId: "free" } } }
      : {},
    updatedAt: new Date("2026-07-12T08:00:00.000Z"),
  }
  const db = {
    commercialOrder: { count: async () => input.orders },
    subscriptionPlan: { findMany: async () => [] },
    tenant: {
      findFirstOrThrow: async () => tenant,
      findUniqueOrThrow: async () => tenant,
    },
    tenantSubscription: { findUnique: async () => null },
  }
  return createCallerFactory(router)({
    db,
    session: {
      session: { id: "session", token: "inert" },
      user: { id: "actor" },
    },
    tenantContext: {
      tenant: {
        id: "tenant",
        dataClassification: "LIVE",
        qaPurgeStartedAt: null,
      },
      membership: { id: "membership", role: "OWNER" },
      activeStore: { id: "store" },
      stores: [{ id: "store" }],
    },
    qaSessionScope: null,
  } as never)
}

test("the inbox learns when Free has used this month's orders", async () => {
  const atCap = await caller({
    free: true,
    orders: 50,
  }).storefrontRequests.orderAllowance()
  expect(atCap).toMatchObject({ limit: 50, planName: "Free", used: 50 })
  expect(new Date(atCap?.resetsAt ?? 0).getUTCDate()).toBe(1)
  expect(
    await caller({
      free: true,
      orders: 49,
    }).storefrontRequests.orderAllowance(),
  ).toBeNull()
  expect(
    await caller({
      free: false,
      orders: 500,
    }).storefrontRequests.orderAllowance(),
  ).toBeNull()
})

test("approving past the monthly cap is a readable 403, not a 500", async () => {
  const error = await caller({ free: true, orders: 50 })
    .storefrontRequests.confirmOrder({
      requestId: "request",
      expectedRevision: 1,
    })
    .catch((caught: unknown) => caught)
  expect(error).toMatchObject({
    code: "FORBIDDEN",
    message:
      "Free includes 50 orders a month. Upgrade your plan to record more orders this month.",
  })
})
