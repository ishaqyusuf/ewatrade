import { expect, test } from "bun:test"
import { OpenAPIHono } from "@hono/zod-openapi"
import { registerDomainPaystackWebhook } from "../domains/paystack-webhook"
import { registerStoreNotificationRoutes } from "./store-notifications"

test("unsigned probes are client errors and disabled signed deliveries remain retryable", async () => {
  const mode = process.env.DOMAIN_PAYSTACK_MODE
  const enabled = process.env.STORE_BILLING_ENABLED
  try {
    process.env.DOMAIN_PAYSTACK_MODE = "shared"
    process.env.STORE_BILLING_ENABLED = "true"
    const app = new OpenAPIHono()
    registerDomainPaystackWebhook(app)
    let verified = 0
    registerStoreNotificationRoutes(app, {
      verifyAppleNotification: async () => {
        verified++
        throw new Error("unexpected verifier")
      },
    })
    const path = "/api/domains/webhooks/paystack"
    expect((await app.request(path, { method: "POST" })).status).toBe(401)
    expect(
      (
        await app.request(path, {
          method: "POST",
          headers: { "paystack-signature": "present" },
        })
      ).status,
    ).toBe(503)
    expect(
      (
        await app.request(path, {
          method: "POST",
          headers: { "x-paystack-signature": "present" },
        })
      ).status,
    ).toBe(503)
    for (const body of ["", "{", "{}", "null", '{"signedPayload":" "}']) {
      const res = await app.request("/webhooks/store/apple", {
        method: "POST",
        body,
      })
      expect(res.status).toBe(400)
    }
    expect(verified).toBe(0)
  } finally {
    for (const [key, value] of Object.entries({
      DOMAIN_PAYSTACK_MODE: mode,
      STORE_BILLING_ENABLED: enabled,
    })) {
      if (value === undefined) Reflect.deleteProperty(process.env, key)
      else process.env[key] = value
    }
  }
})
