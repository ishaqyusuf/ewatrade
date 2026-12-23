import { expect, test } from "bun:test"
import { createHmac } from "node:crypto"
import { OpenAPIHono } from "@hono/zod-openapi"
import { routeSharedPaystackEvent } from "./paystack-domain-routing"
import { registerPaystackSubscriptionWebhook } from "./paystack-subscription-webhook"

const reference = `domain_${"a".repeat(32)}`
const payment = {
  reference,
  amount: 500000,
  currency: "NGN",
  status: "success",
}
const charge = { event: "charge.success", data: payment }
const refund = {
  event: "refund.processed",
  data: { id: 93, transaction_reference: reference },
}
function setup() {
  const calls = {
    orders: [] as unknown[],
    subscriptions: [] as unknown[],
    paths: [] as string[],
  }
  const state = {
    enabled: true,
    fail: false,
    receipt: { ...payment } as Record<string, unknown>,
  }
  const app = new OpenAPIHono()
  registerPaystackSubscriptionWebhook(app, {
    configured: () => true,
    secrets: () => [
      { kind: "legacy", secret: "fixture" },
      { kind: "signing", secret: "whsec_test" },
    ],
    process: async (event) => {
      calls.subscriptions.push(event)
    },
    routeDomain: (payload) =>
      routeSharedPaystackEvent(payload, {
        approved: () => state.enabled,
        retrieve: async (path) => {
          calls.paths.push(path)
          return state.receipt
        },
        accept: async (event) => {
          if (state.fail) throw Error("private")
          calls.orders.push(event)
        },
      }),
  })
  const post = async (payload: unknown, auth = "signed") => {
    const body = JSON.stringify(payload)
    const t = Math.floor(Date.now() / 1000)
    const headers: Record<string, string> =
      auth === "signed"
        ? {
            "paystack-signature": `t=${t},v1=whk_test:${createHmac(
              "sha512",
              "whsec_test",
            )
              .update(`${t}.${body}`)
              .digest("hex")}`,
          }
        : {
            "x-paystack-signature": createHmac("sha512", auth)
              .update(body)
              .digest("hex"),
          }
    return (
      await app.request("/api/billing/webhooks/paystack", {
        method: "POST",
        body,
        headers,
      })
    ).status
  }
  return { calls, state, post }
}

test("rejects unsigned traffic before lookup, routes both signature formats and retains no card data", async () => {
  const { post, calls } = setup()
  expect(await post(charge, "wrong")).toBe(401)
  expect(calls.paths).toEqual([])
  for (const auth of ["signed", "fixture"])
    expect(
      await post(
        {
          event: charge.event,
          data: { ...payment, authorization: { secret: "private" } },
        },
        auth,
      ),
    ).toBe(200)
  expect(calls.orders).toEqual([charge, charge])
  expect(calls.paths).toEqual(Array(2).fill(`/transaction/verify/${reference}`))
  expect(calls.subscriptions).toEqual([])
})

test("subscription charges, renewals and refunds keep their handler even with domain metadata or sales held", async () => {
  const { post, calls, state } = setup()
  state.enabled = false
  const events = [
    {
      event: "charge.success",
      data: { reference: "ewasub-123", metadata: { domainOrderId: "spoof" } },
    },
    { event: "invoice.update", data: {} },
    { event: "subscription.disable", data: {} },
    {
      event: "refund.processed",
      data: { transaction: { reference: "ewasub-123" } },
    },
  ]
  for (const e of events) expect(await post(e)).toBe(200)
  expect(await post(charge)).toBe(503)
  expect(calls.subscriptions).toEqual(events)
  expect(calls.orders).toEqual([])
  expect(calls.paths).toEqual([])
})

test("wrong receipt or unavailable queue stays retryable and never falls through", async () => {
  const { post, calls, state } = setup()
  for (const change of [
    { reference: "foreign" },
    { currency: "USD" },
    { amount: 1 },
    { status: "pending" },
  ]) {
    state.receipt = { ...payment, ...change }
    expect(await post(charge)).toBe(503)
  }
  state.receipt = payment
  state.fail = true
  expect(await post(charge)).toBe(503)
  expect(calls.orders).toEqual([])
  state.fail = false
  expect(await post(charge)).toBe(200)
  expect(calls.orders).toEqual([charge])
  expect(calls.subscriptions).toEqual([])
})

test("flat, nested and id-only refunds require matching provider evidence", async () => {
  const { post, calls, state } = setup()
  const receipt = {
    id: 93,
    status: "processed",
    currency: "NGN",
    amount: 500000,
    transaction: { reference },
  }
  for (const bad of [
    { id: 90 },
    { status: "pending" },
    { transaction: { reference: "ewasub-123" } },
  ]) {
    state.receipt = { ...receipt, ...bad }
    expect(await post(refund)).toBe(503)
  }
  state.receipt = receipt
  expect(
    await post({
      event: refund.event,
      data: { ...refund.data, transaction: { reference: "ewasub-123" } },
    }),
  ).toBe(503)
  expect(calls.orders).toEqual([])
  for (const data of [
    refund.data,
    { id: 93, transaction: { reference } },
    { id: 93 },
  ])
    expect(await post({ event: refund.event, data })).toBe(200)
  expect(calls.orders).toHaveLength(3)
  expect(calls.subscriptions).toEqual([])
  expect(calls.paths.every((p) => p === "/refund/93")).toBe(true)
})

test("refund progress stays with domains and unrelated event types keep the billing path", async () => {
  const { post, calls } = setup()
  for (const event of ["refund.failed", "refund.pending", "refund.processing"])
    expect(await post({ event, data: refund.data })).toBe(200)
  expect(calls.orders).toHaveLength(3)
  expect(calls.paths).toEqual([])
  expect(
    await post({
      event: "customeridentification.success",
      data: { reference },
    }),
  ).toBe(200)
  expect(calls.subscriptions).toHaveLength(1)
})

test("ID-only subscription refunds return to billing after identification", async () => {
  const { post, calls, state } = setup()
  state.receipt = { id: 93, transaction: { reference: "ewasub-123" } }
  const payload = { event: refund.event, data: { id: 93 } }
  expect(await post(payload)).toBe(200)
  expect(calls.subscriptions).toEqual([payload])
  expect(calls.orders).toEqual([])
})
