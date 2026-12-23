import { describe, expect, test } from "bun:test"

import {
  createDomainOrder,
  createDomainQuote,
  createExternalDomainConnection,
  dispatchPaidDomainRegistration,
  markDomainOrderPaid,
  markDomainOrderRefunded,
  reconcileManagedDomain,
  recordDomainRefundEvent,
} from "./domains"
import type { DbClient } from "./types"

describe("managed domain queries", () => {
  test("rejects a hostname already owned by another workspace", async () => {
    let upsertCalled = false
    const db = {
      domainConnection: {
        findUnique: async () => null,
        upsert: async () => {
          upsertCalled = true
        },
      },
      store: {
        findFirst: async () => ({ id: "store_1" }),
      },
      tenantHostname: {
        findUnique: async () => ({ tenantId: "tenant_other" }),
      },
    } as unknown as DbClient

    await expect(
      createExternalDomainConnection(db, {
        hostname: "acme.com",
        ownershipTokenHash: "hash",
        ownershipTokenValue: "token",
        storeId: "store_1",
        tenantId: "tenant_1",
        vercelProjectId: "project_1",
      }),
    ).rejects.toThrow("This hostname belongs to another workspace.")
    expect(upsertCalled).toBe(false)
  })

  test("does not promote an unknown registrar state to active", async () => {
    let updateData: Record<string, unknown> | undefined
    const db = {
      managedDomain: {
        update: async ({ data }: { data: Record<string, unknown> }) => {
          updateData = data
          return data
        },
      },
    } as unknown as DbClient

    await reconcileManagedDomain(db, {
      expiresAt: null,
      managedDomainId: "domain_1",
      providerDomainId: null,
      providerStatus: "unknown",
    })

    expect(updateData?.status).toBeUndefined()
  })

  test("maps an authoritative active state to the managed domain", async () => {
    let updateData: Record<string, unknown> | undefined
    const db = {
      managedDomain: {
        update: async ({ data }: { data: Record<string, unknown> }) => {
          updateData = data
          return data
        },
      },
    } as unknown as DbClient

    await reconcileManagedDomain(db, {
      expiresAt: new Date("2027-07-24T00:00:00.000Z"),
      managedDomainId: "domain_1",
      providerDomainId: "provider_1",
      providerStatus: "active",
    })

    expect(updateData).toMatchObject({
      providerDomainId: "provider_1",
      status: "ACTIVE",
    })
  })

  test("does not revive an order after its refund started", async () => {
    let updateCalled = false
    const refundedOrder = {
      amountMinor: 100_000,
      checkoutUrl: null,
      createdAt: new Date("2026-07-24T00:00:00.000Z"),
      currencyCode: "NGN",
      failureCode: "REGISTRATION_FAILED",
      failureMessage: "Registration failed",
      id: "order_1",
      normalizedDomain: "acme.com.ng",
      paymentReference: "payment_1",
      paymentStatus: "REFUND_PENDING",
      provider: "GO54",
      registeredAt: null,
      registrationStatus: "FAILED",
      updatedAt: new Date("2026-07-24T00:00:00.000Z"),
    }
    const tx = {
      domainOrder: {
        findUnique: async () => refundedOrder,
        update: async () => {
          updateCalled = true
        },
      },
    }
    const db = {
      $transaction: async (
        operation: (transaction: typeof tx) => Promise<unknown>,
      ) => operation(tx),
    }

    const result = await markDomainOrderPaid(db as never, {
      amountMinor: 100_000,
      currencyCode: "NGN",
      paymentReference: "payment_1",
      providerEventId: "charge.success:payment_1",
      rawEvent: {},
    })

    expect(result.newlyPaid).toBe(false)
    expect(result.order.paymentStatus).toBe("REFUND_PENDING")
    expect(updateCalled).toBe(false)
  })

  test("records non-terminal refund webhooks idempotently", async () => {
    let upsertArgs: Record<string, unknown> | undefined
    const tx = {
      domainEvent: {
        upsert: async (args: Record<string, unknown>) => {
          upsertArgs = args
          return args
        },
      },
      domainOrder: {
        findUniqueOrThrow: async () => ({
          id: "order_1",
          provider: "GO54",
          tenantId: "tenant_1",
        }),
      },
    }
    const db = {
      $transaction: async (
        operation: (transaction: typeof tx) => Promise<unknown>,
      ) => operation(tx),
    }

    await recordDomainRefundEvent(db as never, {
      paymentReference: "payment_1",
      providerEventId: "refund.failed:refund_1",
      rawEvent: { event: "refund.failed" },
      status: "FAILED",
    })

    expect(upsertArgs).toMatchObject({
      create: {
        kind: "REFUND",
        orderId: "order_1",
        providerEventId: "refund.failed:refund_1",
        status: "FAILED",
        tenantId: "tenant_1",
      },
      where: {
        provider_providerEventId: {
          provider: "GO54",
          providerEventId: "refund.failed:refund_1",
        },
      },
    })
  })
})

describe("domain purchase protections", () => {
  test("blocks premium quotes, stale orders and checkout retries before payment", async () => {
    const quote = { isPremium: true }
    const input = {
      tenantId: "tenant",
      quoteId: "quote",
      registrantProfileId: "owner",
      idempotencyKey: "retry",
      termsAcceptedAt: new Date(),
      termsVersion: "1",
      paymentReference: "payment",
    }
    await expect(
      createDomainQuote({} as never, quote as never),
    ).rejects.toThrow("Premium domains")
    for (const existing of [null, { ...input, quote }]) {
      const tx = {
        domainOrder: { findUnique: async () => existing },
        domainQuote: { findFirst: async () => quote },
      }
      const db = { $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx) }
      await expect(createDomainOrder(db as never, input)).rejects.toThrow(
        "Premium domains",
      )
    }
  })

  test("a concurrent payment winner is reloaded without another ledger write", async () => {
    const order = {
      id: "order",
      amountMinor: 100,
      currencyCode: "NGN",
      paymentStatus: "PENDING",
      createdAt: new Date(),
      updatedAt: new Date(),
    }
    const tx = {
      domainOrder: {
        findUnique: async () => order,
        updateManyAndReturn: async ({ where }: { where: unknown }) => {
          expect(where).toEqual({
            id: order.id,
            paymentStatus: { in: ["CREATED", "PENDING", "FAILED"] },
          })
          return []
        },
        findUniqueOrThrow: async () => ({ ...order, paymentStatus: "PAID" }),
      },
    }
    const db = { $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx) }
    const result = await markDomainOrderPaid(db as never, {
      amountMinor: 100,
      currencyCode: "NGN",
      paymentReference: "payment",
      providerEventId: "charge.success:payment",
      rawEvent: {},
    })
    expect(result.newlyPaid).toBe(false)
    expect(result.order.paymentStatus).toBe("PAID")
  })

  test("shared refunds must match the entire order before any write", async () => {
    const tx = {
      domainOrder: {
        findUniqueOrThrow: async () => ({
          paymentStatus: "REFUND_PENDING",
          amountMinor: 500000,
          currencyCode: "NGN",
        }),
      },
    }
    const db = { $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx) }
    for (const verifiedRefund of [
      { amount: 499999, currency: "NGN" },
      { amount: 500000, currency: "USD" },
    ]) {
      await expect(
        markDomainOrderRefunded(db as never, {
          verifiedRefund,
          paymentReference: "payment",
          providerEventId: "refund.processed:payment",
          rawEvent: {},
        }),
      ).rejects.toThrow("Domain refund amount or currency does not match.")
    }
  })

  test("concurrent refund delivery returns the winning refund without another event", async () => {
    let reads = 0
    const tx = {
      domainOrder: {
        findUniqueOrThrow: async () => ({
          id: "order",
          paymentStatus: ++reads === 1 ? "REFUND_PENDING" : "REFUNDED",
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
        updateManyAndReturn: async ({ where }: { where: unknown }) => {
          expect(where).toEqual({
            id: "order",
            paymentStatus: { not: "REFUNDED" },
          })
          return []
        },
      },
    }
    const db = { $transaction: (fn: (arg: typeof tx) => unknown) => fn(tx) }
    const result = await markDomainOrderRefunded(db as never, {
      paymentReference: "payment",
      providerEventId: "refund.processed:payment",
      rawEvent: {},
    })
    expect(result.paymentStatus).toBe("REFUNDED")
  })

  test("a failed dispatch can recover on replay without repeating accepted work", async () => {
    let receipt = false
    let calls = 0
    const db = {
      domainEvent: {
        findUnique: async () => (receipt ? { id: "receipt" } : null),
        createMany: async ({ skipDuplicates }: { skipDuplicates: boolean }) => {
          expect(skipDuplicates).toBe(true)
          receipt = true
        },
      },
    } as unknown as DbClient
    const dispatch = (paymentStatus = "PAID", registrationStatus = "PENDING") =>
      dispatchPaidDomainRegistration(
        db,
        {
          id: "order",
          tenantId: "tenant",
          provider: "GO54",
          paymentStatus,
          registrationStatus,
        } as never,
        async () => {
          if (++calls === 1) throw new Error("offline")
        },
      )
    await dispatch("REFUNDED")
    await dispatch("REFUND_PENDING")
    await dispatch("PAID", "UNCERTAIN")
    await dispatch("PAID", "REGISTERING")
    expect(calls).toBe(0)
    await expect(dispatch()).rejects.toThrow("offline")
    expect(receipt).toBe(false)
    await dispatch()
    await dispatch()
    expect(calls).toBe(2)
    expect(receipt).toBe(true)
  })
})
