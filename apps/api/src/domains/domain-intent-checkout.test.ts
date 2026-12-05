import { describe, expect, test } from "bun:test"

import type { DomainSearchCheckOutcome } from "@ewatrade/domain-search/client"
import { type DomainAvailability, encryptRegistrant } from "@ewatrade/domains"

import { initializeDomainOrderCheckout } from "./checkout"
import {
  type CheckoutOrder,
  type IntentCheckoutPorts,
  type IntentForCheckout,
  startDomainIntentCheckout,
} from "./domain-intent-checkout"

const ENV = {
  DOMAIN_FIXED_FEE_MINOR: "100000",
  DOMAIN_PRICE_MARKUP_BPS: "2000",
}

type World = {
  intent: IntentForCheckout
  orders: Map<string, CheckoutOrder & { idempotencyKey: string }>
  paystackCalls: Array<{ amountMinor: number; reference: string }>
  quotes: number
  searchCalls: string[][]
  checks: string[]
}

/** In-memory ports around the real Paystack half with a fake Paystack. */
function setup(options: {
  search: Record<string, Partial<DomainAvailability>> | "offline"
  registrant?: boolean
  intent?: Partial<IntentForCheckout>
}) {
  const world: World = {
    checks: [],
    intent: {
      checkoutAttempt: 0,
      domainOrder: null,
      id: "intent_1",
      normalizedDomain: "acme.com.ng",
      status: "AVAILABLE",
      storeId: "store_1",
      tld: "com.ng",
      ...options.intent,
    },
    orders: new Map(),
    paystackCalls: [],
    quotes: 0,
    searchCalls: [],
  }
  const registrantPayload = encryptRegistrant({
    addressLine1: "1 Broad St",
    city: "Lagos",
    countryCode: "NG",
    email: "owner@acme.test",
    firstName: "Ada",
    lastName: "Obi",
    phoneCountryCode: "+234",
    phoneNumber: "8012345678",
    region: "Lagos",
  })
  const fakeDb = {
    domainOrder: {
      update: async ({
        data,
        where,
      }: {
        data: { checkoutUrl: string; paymentStatus: string }
        where: { id: string; tenantId: string }
      }) => {
        expect(where.tenantId).toBe("tenant_1")
        const order = world.orders.get(where.id)
        if (!order) throw new Error("missing order")
        Object.assign(order, data)
        return {
          ...order,
          createdAt: new Date(),
          failureCode: null,
          failureMessage: null,
          registeredAt: null,
          registrationStatus: "PENDING",
          updatedAt: new Date(),
        }
      },
    },
    domainRegistrantProfile: {
      findUnique: async () =>
        options.registrant === false
          ? null
          : { encryptedPayload: registrantPayload, id: "profile_1" },
    },
  }
  const fakePaystack = {
    initializeTransaction: async (params: {
      amountMinor: number
      reference: string
    }) => {
      world.paystackCalls.push(params)
      return {
        accessCode: "ac",
        authorizationUrl: `https://checkout.paystack.test/${params.reference}`,
        reference: params.reference,
      }
    },
  }
  let reference = 0
  const ports: IntentCheckoutPorts = {
    createOrder: async (input) => {
      const existing = [...world.orders.values()].find(
        (order) => order.idempotencyKey === input.idempotencyKey,
      )
      if (existing) return existing
      const order = {
        amountMinor: 700_000,
        checkoutUrl: null,
        currencyCode: "NGN",
        id: `order_${world.orders.size + 1}`,
        idempotencyKey: input.idempotencyKey,
        normalizedDomain: world.intent.normalizedDomain,
        paymentReference: input.paymentReference,
        paymentStatus: "CREATED",
        provider: "GO54",
      }
      world.orders.set(order.id, order)
      return order
    },
    createQuote: async (quote) => {
      expect(quote.storeId).toBe("store_1")
      world.quotes += 1
      return { id: `quote_${world.quotes}` }
    },
    env: ENV,
    initializeCheckout: (order) =>
      initializeDomainOrderCheckout(fakeDb as never, {
        assertLiveReady: () => {},
        callbackUrl: (id) =>
          `https://dash.test/setup/domain?domainOrderId=${id}`,
        order,
        paystack: fakePaystack,
        tenantId: "tenant_1",
      }),
    linkOrder: async (orderId) => {
      const order = world.orders.get(orderId)
      world.intent = {
        ...world.intent,
        domainOrder: order ? { ...order } : null,
        status: "AWAITING_PAYMENT",
      }
    },
    loadIntent: async () => {
      const order = world.intent.domainOrder
        ? world.orders.get(world.intent.domainOrder.id)
        : null
      return {
        ...world.intent,
        domainOrder: order ? { ...order } : world.intent.domainOrder,
      }
    },
    newPaymentReference: () => `domain_ref_${++reference}`,
    recordCheck: async ({ status }) => {
      world.checks.push(status)
    },
    registrantProfileId: async () =>
      options.registrant === false ? null : "profile_1",
    reserveAttempt: async (expected) => {
      if (world.intent.checkoutAttempt !== expected) return false
      world.intent = { ...world.intent, checkoutAttempt: expected + 1 }
      return true
    },
    search: {
      async check(domains): Promise<DomainSearchCheckOutcome> {
        world.searchCalls.push(domains)
        if (options.search === "offline")
          return { reason: "unreachable", status: "offline" }
        const table = options.search
        return {
          checkedAt: "2026-12-05T08:00:00.000Z",
          results: domains.map((domain) => ({
            available: false,
            domain,
            isPremium: false,
            provider: "GO54" as const,
            registrationPrice: { amountMinor: 500_000, currencyCode: "NGN" },
            renewalPrice: null,
            ...table[domain],
          })),
          status: "ok",
        }
      },
    },
  }
  return { ports, world }
}

describe("startDomainIntentCheckout", () => {
  test("offline: returns offline and charges nothing", async () => {
    const { ports, world } = setup({ search: "offline" })
    expect(await startDomainIntentCheckout(ports)).toEqual({
      domain: "acme.com.ng",
      status: "offline",
    })
    expect(world.quotes).toBe(0)
    expect(world.paystackCalls).toHaveLength(0)
    expect(world.checks).toEqual([])
  })

  test("taken: records TAKEN, offers alternatives, charges nothing", async () => {
    const { ports, world } = setup({
      search: { "acmehq.com.ng": { available: true } },
    })
    const result = await startDomainIntentCheckout(ports)
    expect(result).toMatchObject({ domain: "acme.com.ng", status: "taken" })
    if (result.status !== "taken") throw new Error(result.status)
    expect(result.suggestions.map((item) => item.domain)).toEqual([
      "acmehq.com.ng",
    ])
    expect(world.checks).toEqual(["TAKEN"])
    expect(world.paystackCalls).toHaveLength(0)
  })

  test("premium: not purchasable at launch", async () => {
    const { ports, world } = setup({
      search: { "acme.com.ng": { available: true, isPremium: true } },
    })
    expect(await startDomainIntentCheckout(ports)).toEqual({
      domain: "acme.com.ng",
      reason: "premium",
      status: "unavailable",
    })
    expect(world.paystackCalls).toHaveLength(0)
  })

  test("needs registrant details before any check or charge", async () => {
    const { ports, world } = setup({
      registrant: false,
      search: { "acme.com.ng": { available: true } },
    })
    expect((await startDomainIntentCheckout(ports)).status).toBe(
      "needs_registrant",
    )
    expect(world.searchCalls).toHaveLength(0)
  })

  test("available: fresh quote + order on the intent's store, Paystack once", async () => {
    const { ports, world } = setup({
      search: { "acme.com.ng": { available: true } },
    })
    const result = await startDomainIntentCheckout(ports)
    expect(result).toEqual({
      amount: { amountMinor: 700_000, currencyCode: "NGN" },
      checkoutUrl: "https://checkout.paystack.test/domain_ref_1",
      domain: "acme.com.ng",
      orderId: "order_1",
      reused: false,
      status: "checkout",
    })
    expect(world.paystackCalls).toEqual([
      expect.objectContaining({
        amountMinor: 700_000,
        reference: "domain_ref_1",
      }),
    ])
    expect(world.intent.status).toBe("AWAITING_PAYMENT")
    expect([...world.orders.values()][0]?.idempotencyKey).toBe(
      "domain-intent:intent_1:1",
    )
  })

  test("idempotent: a retry reuses the open checkout (no second order/charge)", async () => {
    const { ports, world } = setup({
      search: { "acme.com.ng": { available: true } },
    })
    const first = await startDomainIntentCheckout(ports)
    const second = await startDomainIntentCheckout(ports)
    if (first.status !== "checkout") throw new Error(first.status)
    expect(second).toEqual({ ...first, reused: true })
    expect(world.orders.size).toBe(1)
    expect(world.quotes).toBe(1)
    expect(world.paystackCalls).toHaveLength(1)
  })

  test("idempotent: a lost attempt race hands back the winner's checkout", async () => {
    const { ports, world } = setup({
      search: { "acme.com.ng": { available: true } },
    })
    // The intent as this request read it, before the winner committed.
    const stale = { ...world.intent }
    await startDomainIntentCheckout(ports)
    let reads = 0
    const racing: IntentCheckoutPorts = {
      ...ports,
      loadIntent: async () =>
        reads++ === 0 ? { ...stale } : ports.loadIntent(),
    }
    const result = await startDomainIntentCheckout(racing)
    expect(result).toMatchObject({ orderId: "order_1", reused: true })
    expect(world.paystackCalls).toHaveLength(1)
  })

  test("re-checks even when reusing: a name taken since is not paid for", async () => {
    const { ports, world } = setup({
      search: { "acme.com.ng": { available: true } },
    })
    await startDomainIntentCheckout(ports)
    const takenNow = setup({ search: {} })
    const result = await startDomainIntentCheckout({
      ...ports,
      search: takenNow.ports.search,
    })
    expect(result.status).toBe("taken")
    expect(world.paystackCalls).toHaveLength(1)
  })

  test("paid and cancelled intents never start a payment", async () => {
    for (const intent of [
      { status: "PAID" as const },
      {
        domainOrder: {
          amountMinor: 1,
          checkoutUrl: "x",
          currencyCode: "NGN",
          id: "order_9",
          paymentStatus: "PAID",
        },
      },
    ]) {
      const { ports, world } = setup({
        intent,
        search: { "acme.com.ng": { available: true } },
      })
      expect((await startDomainIntentCheckout(ports)).status).toBe("paid")
      expect(world.searchCalls).toHaveLength(0)
    }
    const cancelled = setup({
      intent: { status: "CANCELLED" },
      search: { "acme.com.ng": { available: true } },
    })
    expect((await startDomainIntentCheckout(cancelled.ports)).status).toBe(
      "cancelled",
    )
  })

  test("an intent not yet on a store cannot be paid", async () => {
    const { ports } = setup({
      intent: { storeId: null },
      search: { "acme.com.ng": { available: true } },
    })
    await expect(startDomainIntentCheckout(ports)).rejects.toThrow(
      "Finish setting up your store",
    )
  })
})
