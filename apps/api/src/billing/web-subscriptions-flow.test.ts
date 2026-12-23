import { afterEach, beforeEach, expect, mock, test } from "bun:test"
import { createHmac } from "node:crypto"
import type { PrismaClient } from "@ewatrade/db"
import * as ownerBilling from "@ewatrade/db/owner-billing"
import { toPublicError } from "@ewatrade/errors"
import {
  isWebReconciliationConfigured,
  paystackWebhookSecrets,
} from "@ewatrade/payments/web-subscriptions"
import { OpenAPIHono } from "@hono/zod-openapi"
import { TRPCError } from "@trpc/server"

/**
 * The website payment path end to end at the API layer: checkout start, the
 * return from Paystack, and signed webhook replays. Paystack is a stubbed
 * fetch; the owner-billing ports are an in-memory journal (their own
 * transactional rules are covered in packages/db owner-billing tests).
 */

const accountId = "5e882a1e-d161-44cc-844c-4c0e94410011"
const checkoutId = "5e882a1e-d161-44cc-844c-4c0e94410012"
const reference = `ewasub-${checkoutId}`
const product = {
  provider: "paystack",
  planId: "starter",
  productId: "PLN_starter",
  currency: "NGN",
  amountMinor: 500_000,
  referenceNgnMinor: 500_000,
  countries: ["NG"],
} as const

type Session = {
  id: string
  status: "PENDING" | "COMPLETED"
  checkoutUrl: string | null
  facts: {
    accountId: string
    environment: "sandbox" | "production"
    product: typeof product
    country: string
    state: string
  }
}
const journal = {
  block: null as null | "app_store" | "play_store" | "subscription",
  session: null as Session | null,
  bindings: [] as Array<Record<string, unknown>>,
  charges: new Map<string, Record<string, unknown>>(),
  applyCalls: [] as Array<Record<string, unknown>>,
}

mock.module("@ewatrade/db/owner-billing", () => ({
  ...ownerBilling,
  bindOwnerWebSubscription: async (
    _db: unknown,
    binding: Record<string, unknown>,
  ) => {
    journal.bindings.push(binding)
  },
  getOrCreateOwnerBillingAccount: async () => ({ id: accountId }),
  findOwnerBillingAccount: async () => ({ id: accountId }),
  prepareOwnerWebCheckout: async (
    _db: unknown,
    input: { environment: "sandbox" | "production"; country: string },
  ) => {
    if (journal.block)
      throw new ownerBilling.OwnerWebCheckoutRefusal(
        ownerBilling.ownerWebCheckoutBlockMessage(journal.block),
      )
    journal.session = {
      id: checkoutId,
      status: "PENDING",
      checkoutUrl: null,
      facts: {
        accountId,
        environment: input.environment,
        product,
        country: input.country,
        state: "preparing",
      },
    }
    return {
      session: journal.session,
      facts: journal.session.facts,
      dispatch: true,
    }
  },
  finishOwnerWebCheckout: async (
    _db: unknown,
    input: { id: string; state: string; checkoutUrl?: string },
  ) => {
    const session = journal.session
    if (session?.id !== input.id) throw new Error("Unknown checkout.")
    session.facts.state = input.state
    session.checkoutUrl = input.checkoutUrl ?? null
    return session
  },
  latestOwnerWebCheckout: async () => journal.session,
  findOwnerWebCheckout: async (_db: unknown, id: string) =>
    journal.session?.id === id
      ? { session: journal.session, facts: journal.session.facts }
      : null,
  applyOwnerWebCharge: async (
    _db: unknown,
    receipt: Record<string, unknown> & { reference: string },
  ) => {
    journal.applyCalls.push(receipt)
    if (journal.charges.has(receipt.reference))
      return { applied: false, tenantId: "business" }
    journal.charges.set(receipt.reference, receipt)
    if (journal.session) journal.session.status = "COMPLETED"
    return { applied: true, tenantId: "business" }
  },
}))

const {
  checkWebSubscriptionPayment,
  createWebSubscriptionCheckout,
  processPaystackSubscriptionEvent,
} = await import("./web-subscriptions")
const { registerPaystackSubscriptionWebhook } = await import(
  "./paystack-subscription-webhook"
)

const base = {
  OWNER_BILLING_ENABLED: "true",
  WEB_BILLING_ENABLED: "true",
  WEB_BILLING_RECONCILIATION_ENABLED: "true",
  WEB_BILLING_RETURN_URL: "https://dash.ewatrade.com/settings/billing",
  WEB_BILLING_PRODUCTS: JSON.stringify([product]),
}
const sandboxEnv = {
  ...base,
  APP_ENV: "local",
  STORE_BILLING_ENVIRONMENT: "sandbox",
  WEB_BILLING_ENVIRONMENT: "sandbox",
  PAYSTACK_SUBSCRIPTION_SECRET_KEY: "sk_test_fixture",
}
/** The Live merchant has no sk_live_: a restricted key plus the signing secret. */
const restrictedLiveEnv = {
  ...base,
  APP_ENV: "production",
  STORE_BILLING_ENVIRONMENT: "production",
  WEB_BILLING_ENVIRONMENT: "production",
  WEB_BILLING_RELEASE_APPROVED: "true",
  PAYSTACK_SUBSCRIPTION_SECRET_KEY: "rk_live_fixture",
  PAYSTACK_SUBSCRIPTION_WEBHOOK_SECRET: "whsec_fixture",
}
const environments = [
  ["Test Mode (sk_test_)", sandboxEnv, "test"],
  ["Live restricted key (rk_live_)", restrictedLiveEnv, "live"],
] as const

type PaystackCall = {
  method: string
  path: string
  auth: string
  body: unknown
}
let paystackCalls: PaystackCall[] = []
let initializeStatus = 200
let domain: "test" | "live" = "test"
const realFetch = globalThis.fetch

function paystackResponse(path: string, body: Record<string, unknown> | null) {
  if (path === "/subscription/SUB_legacy")
    return {
      subscription_code: "SUB_legacy",
      customer: { customer_code: "CUS_owner" },
      authorization: { authorization_code: "AUTH_owner" },
      status: "active",
      amount: 3_000_000,
      plan: {
        plan_code: "PLN_legacy",
        amount: 3_000_000,
        currency: "NGN",
        interval: "monthly",
        domain,
      },
    }
  if (path === `/plan/${product.productId}`)
    return {
      plan_code: product.productId,
      interval: "monthly",
      amount: product.amountMinor,
      currency: product.currency,
      domain,
      invoice_limit: 0,
    }
  if (path === "/transaction/initialize")
    return {
      reference: body?.reference,
      authorization_url: "https://checkout.paystack.com/fixture-access",
    }
  if (path === `/transaction/verify/${reference}`)
    return {
      reference,
      status: "success",
      amount: product.amountMinor,
      currency: product.currency,
      domain,
      paid_at: new Date(Date.now() - 60_000).toISOString(),
      plan_object: { plan_code: product.productId },
      metadata: { purpose: "owner_subscription", checkoutId, accountId },
      customer: { customer_code: "CUS_owner" },
      authorization: {
        authorization_code: "AUTH_owner",
        reusable: true,
        channel: "card",
      },
    }
  throw new Error(`Unexpected Paystack call ${path}`)
}

beforeEach(() => {
  journal.block = null
  journal.session = null
  journal.charges.clear()
  journal.bindings = []
  journal.applyCalls = []
  paystackCalls = []
  initializeStatus = 200
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.origin !== "https://api.paystack.co")
      throw new Error("Only Paystack is stubbed.")
    const body = init?.body ? JSON.parse(String(init.body)) : null
    paystackCalls.push({
      method: init?.method ?? "GET",
      path: url.pathname,
      auth: new Headers(init?.headers).get("Authorization") ?? "",
      body,
    })
    if (url.pathname === "/transaction/initialize" && initializeStatus !== 200)
      return Response.json({ status: false }, { status: initializeStatus })
    return Response.json({
      status: true,
      data: paystackResponse(url.pathname, body),
    })
  }) as typeof fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
})

function businessDb(dataClassification: "QA" | "LIVE" = "LIVE") {
  return {
    tenant: {
      findUnique: async () => ({
        countryCode: "NG",
        currencyCode: "NGN",
        dataClassification,
      }),
    },
  } as unknown as PrismaClient
}
test("late Pro subscription creation binds the original verified code after repricing", async () => {
  domain = "test"
  const legacy = {
    ...product,
    planId: "pro",
    productId: "PLN_legacy",
    amountMinor: 3_000_000,
    referenceNgnMinor: 3_000_000,
  }
  const current = {
    ...legacy,
    productId: "PLN_current",
    amountMinor: 3_500_000,
    referenceNgnMinor: 3_500_000,
  }
  const event = {
    event: "subscription.create",
    data: { subscription_code: "SUB_legacy" },
  }
  await processPaystackSubscriptionEvent(businessDb(), event, {
    ...sandboxEnv,
    WEB_BILLING_PRODUCTS: JSON.stringify([product, current, legacy]),
  })
  expect(journal.bindings).toHaveLength(1)
  expect(journal.bindings[0]).toMatchObject({
    productId: legacy.productId,
    subscriptionCode: "SUB_legacy",
    customerCode: "CUS_owner",
  })
})

const owner = {
  actorUserId: "owner",
  tenantId: "business",
  email: "owner@shop.ng",
  planId: "starter" as const,
}

for (const [label, env, mode] of environments) {
  test(`${label}: checkout start checks the saved plan, then opens Paystack with the approved offer`, async () => {
    domain = mode
    const result = await createWebSubscriptionCheckout(businessDb(), owner, env)
    expect(result).toEqual({
      checkoutUrl: "https://checkout.paystack.com/fixture-access",
      checkoutId,
    })
    expect(paystackCalls.map((c) => `${c.method} ${c.path}`)).toEqual([
      `GET /plan/${product.productId}`,
      "POST /transaction/initialize",
    ])
    expect(
      paystackCalls.every(
        (c) => c.auth === `Bearer ${env.PAYSTACK_SUBSCRIPTION_SECRET_KEY}`,
      ),
    ).toBe(true)
    expect(paystackCalls[1]?.body).toMatchObject({
      amount: product.amountMinor,
      currency: "NGN",
      email: "owner@shop.ng",
      plan: product.productId,
      reference,
      callback_url: "https://dash.ewatrade.com/settings/billing",
      channels: ["card"],
      metadata: { purpose: "owner_subscription", checkoutId, accountId },
    })
    expect(journal.session?.facts.state).toBe("ready")
  })

  test(`${label}: back from Paystack the payment is verified once and then reads as recorded`, async () => {
    domain = mode
    await createWebSubscriptionCheckout(businessDb(), owner, env)
    paystackCalls = []
    const first = await checkWebSubscriptionPayment(businessDb(), "owner", env)
    expect(first.message).toContain("Payment verified")
    expect(paystackCalls.map((c) => c.path)).toEqual([
      `/transaction/verify/${reference}`,
    ])
    expect(journal.applyCalls).toHaveLength(1)
    expect(journal.applyCalls[0]).toMatchObject({
      checkoutId,
      accountId,
      reference,
      customerCode: "CUS_owner",
    })
    expect(JSON.stringify(journal.applyCalls[0])).not.toContain("AUTH_owner")
    const second = await checkWebSubscriptionPayment(businessDb(), "owner", env)
    expect(second.message).toContain("Payment is recorded")
    expect(paystackCalls).toHaveLength(1)
    expect(journal.applyCalls).toHaveLength(1)
  })
}

test("a QA business in Test Mode pays with a placeholder address; Live keeps the owner's email", async () => {
  domain = "test"
  await createWebSubscriptionCheckout(
    businessDb("QA"),
    { ...owner, email: "pilot@ishaq.qa.test" },
    sandboxEnv,
  )
  expect(paystackCalls[1]?.body).toMatchObject({
    email: `qa-${accountId}@example.com`,
  })
})

test("an unconfirmed initialize stays uncertain; a definite refusal is failed", async () => {
  domain = "test"
  initializeStatus = 503
  const uncertain = await createWebSubscriptionCheckout(
    businessDb(),
    owner,
    sandboxEnv,
  ).catch((e: unknown) => e)
  expect(toPublicError(uncertain).message).toContain("unconfirmed")
  expect(journal.session?.facts.state).toBe("uncertain")
  initializeStatus = 400
  const failed = await createWebSubscriptionCheckout(
    businessDb(),
    owner,
    sandboxEnv,
  ).catch((e: unknown) => e)
  expect(toPublicError(failed).message).toBe(
    "Checkout could not be opened. No payment was confirmed.",
  )
  expect(journal.session?.facts.state).toBe("failed")
})

test("a plan billed through the App Store is refused clearly before Paystack is called", async () => {
  journal.block = "app_store"
  const error = await createWebSubscriptionCheckout(
    businessDb(),
    owner,
    restrictedLiveEnv,
  ).catch((e: unknown) => e)
  expect(error).toBeInstanceOf(TRPCError)
  expect((error as TRPCError).code).toBe("PRECONDITION_FAILED")
  expect(toPublicError(error).code).toBe("RULE_REJECTED")
  expect(toPublicError(error).message).toBe(
    "Your plan is billed through the App Store. Cancel it there and wait for it to end before paying on the web.",
  )
  expect(paystackCalls).toEqual([])
  expect(journal.session).toBeNull()
})

test("Live restricted key: signed webhook replays apply the charge once; unsigned or legacy-signed events never reach processing", async () => {
  domain = "live"
  const env = restrictedLiveEnv
  await createWebSubscriptionCheckout(businessDb(), owner, env)
  const app = new OpenAPIHono()
  registerPaystackSubscriptionWebhook(app, {
    configured: () => isWebReconciliationConfigured(env),
    secrets: () => paystackWebhookSecrets(env),
    process: (payload) =>
      processPaystackSubscriptionEvent(businessDb(), payload, env),
  })
  const post = (body: string, headers: Record<string, string>) =>
    app.request("/api/billing/webhooks/paystack", {
      method: "POST",
      body,
      headers: { "Content-Type": "application/json", ...headers },
    })
  const signed = (body: string, secret = "whsec_fixture") => {
    const t = Math.floor(Date.now() / 1000)
    const mac = createHmac("sha512", secret)
      .update(`${t}.`)
      .update(body)
      .digest("hex")
    return { "paystack-signature": `t=${t},v1=whk_fixture:${mac}` }
  }
  const body = JSON.stringify({ event: "charge.success", data: { reference } })
  // A restricted key signs nothing, so the legacy header is never accepted.
  const legacy = createHmac("sha512", "rk_live_fixture")
    .update(body)
    .digest("hex")
  expect((await post(body, { "x-paystack-signature": legacy })).status).toBe(
    401,
  )
  expect((await post(body, {})).status).toBe(401)
  expect((await post(body, signed(body, "whsec_other"))).status).toBe(401)
  expect(journal.applyCalls).toHaveLength(0)

  paystackCalls = []
  expect((await post(body, signed(body))).status).toBe(200)
  expect((await post(body, signed(body))).status).toBe(200)
  expect(paystackCalls.map((c) => c.path)).toEqual([
    `/transaction/verify/${reference}`,
    `/transaction/verify/${reference}`,
  ])
  expect(paystackCalls.every((c) => c.auth === "Bearer rk_live_fixture")).toBe(
    true,
  )
  // Both deliveries carry the identical receipt; the journal grants it once.
  expect(journal.applyCalls).toHaveLength(2)
  expect(journal.applyCalls[1]?.reference).toBe(
    journal.applyCalls[0]?.reference,
  )
  expect(journal.charges.size).toBe(1)

  // Another Paystack use of the same merchant is acknowledged and ignored.
  const foreign = JSON.stringify({
    event: "charge.success",
    data: { reference: "order-123" },
  })
  expect((await post(foreign, signed(foreign))).status).toBe(200)
  expect(journal.applyCalls).toHaveLength(2)
})
