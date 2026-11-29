import { expect, test } from "bun:test"
import { readRetailOpsOrderAllowance } from "./retail-ops-subscriptions"
import {
  StorefrontOrderError,
  assertStorefrontOrderAllowance,
} from "./storefront-orders"
import type { DbClient } from "./types"

/** The real plan reader over a tenant on metadata Free (or the launch default). */
function planDb(input: { free: boolean; orders: number }) {
  const counted: unknown[] = []
  const tenant = {
    createdAt: new Date("2026-07-01T08:00:00.000Z"),
    id: "tenant",
    metadata: input.free
      ? { retailOps: { subscription: { planId: "free" } } }
      : {},
    updatedAt: new Date("2026-07-12T08:00:00.000Z"),
  }
  const db = {
    commercialOrder: {
      count: async ({ where }: { where: unknown }) => {
        counted.push(where)
        return input.orders
      },
    },
    subscriptionPlan: { findMany: async () => [] },
    tenant: {
      findFirstOrThrow: async () => tenant,
      findUniqueOrThrow: async () => tenant,
    },
    tenantSubscription: { findUnique: async () => null },
  }
  return { counted, db: db as unknown as DbClient }
}

const now = new Date("2026-11-29T10:00:00.000Z")
const scope = { tenantId: "tenant", businessName: "Mama Ngozi Foods" }

test("Free reports its monthly order allowance and the next UTC month reset", async () => {
  const { db, counted } = planDb({ free: true, orders: 50 })
  expect(
    await readRetailOpsOrderAllowance(db, { now, tenantId: "tenant" }),
  ).toEqual({
    isAtLimit: true,
    limit: 50,
    message:
      "Free includes 50 orders a month. Upgrade your plan to record more orders this month.",
    planName: "Free",
    resetsAt: new Date("2026-12-01T00:00:00.000Z"),
    used: 50,
  })
  expect(counted).toEqual([
    {
      createdAt: { gte: new Date("2026-11-01T00:00:00.000Z") },
      tenantId: "tenant",
    },
  ])
})

test("uncapped plans have no order allowance and skip the count", async () => {
  const { db, counted } = planDb({ free: false, orders: 10_000 })
  expect(
    await readRetailOpsOrderAllowance(db, { now, tenantId: "tenant" }),
  ).toBeNull()
  expect(counted).toEqual([])
})

test("a Free store under its monthly cap accepts website order requests", async () => {
  await assertStorefrontOrderAllowance(
    planDb({ free: true, orders: 49 }).db,
    scope,
    now,
  )
})

test("a Free store at its monthly cap refuses new requests with a customer message", async () => {
  const error = await assertStorefrontOrderAllowance(
    planDb({ free: true, orders: 50 }).db,
    scope,
    now,
  ).catch((caught: unknown) => caught)
  expect(error).toBeInstanceOf(StorefrontOrderError)
  expect(error).toMatchObject({
    code: "UNAVAILABLE",
    message:
      "Mama Ngozi Foods can't take more online orders this month. Message them directly to order.",
  })
})
