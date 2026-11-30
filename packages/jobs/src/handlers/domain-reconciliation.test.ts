import { describe, expect, test } from "bun:test"

import {
  MAX_REFUND_REQUESTS,
  STALLED_REFUND_AFTER_MS,
  retryStalledDomainRefunds,
} from "./domain-reconciliation"

function fakeDb(requestCounts: number[]) {
  const findArgs: Record<string, unknown>[] = []
  const events: Record<string, unknown>[] = []
  const db = {
    domainEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        events.push(data)
        return data
      },
    },
    domainOrder: {
      findMany: async (args: Record<string, unknown>) => {
        findArgs.push(args)
        return requestCounts.map((count, index) => ({
          _count: { events: count },
          amountMinor: 1_200_000,
          currencyCode: "NGN",
          id: `order_${index}`,
          paymentReference: `domain_ref_${index}`,
          tenantId: "tenant_1",
        }))
      },
      update: async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        provider: "GO54",
        tenantId: "tenant_1",
      }),
    },
  }
  return { db: db as never, events, findArgs }
}

describe("stalled domain refund retry", () => {
  test("re-sends a refund that never reached Paystack and records it", async () => {
    const { db, events, findArgs } = fakeDb([1])
    const refunds: Record<string, unknown>[] = []
    const now = new Date("2026-11-30T12:00:00.000Z")

    const retried = await retryStalledDomainRefunds(
      db,
      {
        refundTransaction: async (params) => {
          refunds.push(params)
          return { id: 1, status: "pending" } as never
        },
      },
      { limit: 50, now },
    )

    expect(retried).toBe(1)
    expect(refunds).toEqual([
      {
        amountMinor: 1_200_000,
        currencyCode: "NGN",
        reference: "domain_ref_0",
      },
    ])
    expect(events[0]).toMatchObject({
      kind: "REFUND",
      orderId: "order_0",
      status: "PENDING",
    })
    const where = (findArgs[0]?.where ?? {}) as {
      updatedAt: { lt: Date }
    }
    expect(where.updatedAt.lt.getTime()).toBe(
      now.getTime() - STALLED_REFUND_AFTER_MS,
    )
  })

  test("records a failed retry instead of throwing", async () => {
    const { db, events } = fakeDb([2])

    await retryStalledDomainRefunds(
      db,
      {
        refundTransaction: async () => {
          throw new Error("Paystack is down")
        },
      },
      { limit: 50 },
    )

    expect(events[0]).toMatchObject({
      payload: {
        action: "retry",
        error: "Paystack is down",
        outcome: "failed",
      },
      status: "FAILED",
    })
  })

  test("stops retrying after the request limit so an operator takes over", async () => {
    const { db, events } = fakeDb([MAX_REFUND_REQUESTS])
    let called = false

    const retried = await retryStalledDomainRefunds(
      db,
      {
        refundTransaction: async () => {
          called = true
          return {} as never
        },
      },
      { limit: 50 },
    )

    expect(retried).toBe(0)
    expect(called).toBe(false)
    expect(events).toHaveLength(0)
  })
})
