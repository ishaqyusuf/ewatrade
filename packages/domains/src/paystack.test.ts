import { describe, expect, test } from "bun:test"
import { createHmac } from "node:crypto"

import {
  PaystackClient,
  domainPaystackKey,
  parsePaystackRefundEvent,
  verifyPaystackSignature,
} from "./paystack"

describe("Paystack webhooks", () => {
  test("accepts only the SHA-512 signature for the raw body", () => {
    const body = JSON.stringify({ event: "charge.success" })
    const signature = createHmac("sha512", "secret").update(body).digest("hex")

    expect(
      verifyPaystackSignature({ body, secretKey: "secret", signature }),
    ).toBe(true)
    expect(
      verifyPaystackSignature({
        body: `${body} `,
        secretKey: "secret",
        signature,
      }),
    ).toBe(false)
  })

  test("parses Paystack's documented refund webhook shape", () => {
    expect(
      parsePaystackRefundEvent({
        data: {
          refund_reference: "refund_1",
          status: "processed",
          transaction_reference: "domain_payment_1",
        },
        event: "refund.processed",
      }),
    ).toEqual({
      event: "refund.processed",
      paymentReference: "domain_payment_1",
      providerEventId: "refund.processed:refund_1",
      status: "processed",
    })
  })

  test("accepts the legacy nested transaction refund shape", () => {
    expect(
      parsePaystackRefundEvent({
        data: {
          status: "processed",
          transaction: { reference: "domain_payment_1" },
        },
        event: "refund.processed",
      })?.paymentReference,
    ).toBe("domain_payment_1")
  })
})

describe("domain merchant isolation", () => {
  const prod = {
    APP_ENV: "production",
    NODE_ENV: "production",
    DOMAIN_PAYSTACK_SECRET_KEY: "sk_live_fixture",
  }
  test("uses a dedicated key for the selected environment only", () => {
    expect(domainPaystackKey(prod)).toBe("sk_live_fixture")
    expect(
      domainPaystackKey({
        ...prod,
        DOMAIN_PAYSTACK_SECRET_KEY: "sk_test_fixture",
      }),
    ).toBeNull()
    expect(domainPaystackKey({ ...prod, NODE_ENV: "test" })).toBeNull()
    for (const APP_ENV of ["dev", "local"]) {
      const local = { APP_ENV, NODE_ENV: "development" }
      expect(
        domainPaystackKey({
          ...local,
          DOMAIN_PAYSTACK_SECRET_KEY: " sk_test_fixture ",
        }),
      ).toBe("sk_test_fixture")
      expect(domainPaystackKey({ ...prod, ...local })).toBeNull()
    }
    for (const APP_ENV of ["preview", "staging", undefined]) {
      expect(domainPaystackKey({ ...prod, APP_ENV })).toBeNull()
    }
  })
  test("never reuses another payment flow's key or accepts a public key", () => {
    for (const name of [
      "PAYSTACK_SECRET_KEY",
      "PAYSTACK_SUBSCRIPTION_SECRET_KEY",
      "PAYSTACK_SUBSCRIPTION_WEBHOOK_SECRET",
    ]) {
      expect(
        domainPaystackKey({ ...prod, [name]: " sk_live_fixture " }),
      ).toBeNull()
      expect(
        domainPaystackKey({
          ...prod,
          [name]: "sk_live_fixture",
          DOMAIN_PAYSTACK_SECRET_KEY: undefined,
        }),
      ).toBeNull()
    }
    for (const key of ["", "pk_live_fixture", "sk_live_", "sk_live_a b"]) {
      expect(
        domainPaystackKey({ ...prod, DOMAIN_PAYSTACK_SECRET_KEY: key }),
      ).toBeNull()
    }
  })
})

test("shared mode needs explicit selection, supports restricted merchant keys and isolates environments", () => {
  const env = {
    APP_ENV: "production",
    NODE_ENV: "production",
    PAYSTACK_SUBSCRIPTION_SECRET_KEY: "rk_live_merchant",
  }
  expect(domainPaystackKey(env)).toBeNull()
  const shared = { ...env, DOMAIN_PAYSTACK_MODE: "shared" }
  expect(domainPaystackKey(shared)).toBe("rk_live_merchant")
  expect(
    domainPaystackKey({
      ...shared,
      PAYSTACK_SUBSCRIPTION_SECRET_KEY: undefined,
      DOMAIN_PAYSTACK_SECRET_KEY: "rk_live_jobs",
    }),
  ).toBe("rk_live_jobs")
  for (const key of [
    "rk_test_other",
    "pk_live_other",
    "whsec_other",
    "rk_live_",
    "rk_live_a b",
  ])
    expect(
      domainPaystackKey({ ...shared, PAYSTACK_SUBSCRIPTION_SECRET_KEY: key }),
    ).toBeNull()
  expect(domainPaystackKey({ ...shared, APP_ENV: "preview" })).toBeNull()
  expect(
    domainPaystackKey({ ...shared, DOMAIN_PAYSTACK_MODE: "typo" }),
  ).toBeNull()
})

test("checkout cannot switch to another payment reference", async () => {
  const client = new PaystackClient({
    secretKey: "sk_test_fixture",
    fetch: (async (_url, options) => {
      expect(options?.redirect).toBe("error")
      return Response.json({
        status: true,
        data: {
          access_code: "code",
          authorization_url: "https://example.invalid/pay",
          reference: "other",
        },
      })
    }) as typeof fetch,
  })
  await expect(
    client.initializeTransaction({
      amountMinor: 500000,
      currencyCode: "NGN",
      callbackUrl: "https://example.invalid/",
      reference: "domain_fixture",
      email: "demo@example.invalid",
      metadata: {},
    }),
  ).rejects.toThrow("different checkout reference")
})
