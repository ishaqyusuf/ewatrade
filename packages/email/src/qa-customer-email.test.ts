import { afterAll, beforeAll, expect, test } from "bun:test"
import { evaluateQaCustomerEmail } from "./qa-customer-email"

const env = {
  APP_ENV: "preview",
  QA_POLICY_URL: "https://oversight.example.test/api/qa-policy/v1/ewatrade",
  QA_POLICY_READ_KEY: "customer-email-policy-reader-at-least-32-chars",
}
const originalFetch = globalThis.fetch
beforeAll(() => {
  globalThis.fetch = Object.assign(
    async () =>
      Response.json({
        projectId: "ewatrade",
        revision: 1,
        environments: { development: true, preview: true },
        entries: [
          {
            id: "57da5d46-6b28-44ef-8be7-d29eb6171f3f",
            email: "tester@example.com",
            qa: "sample.qa.test",
            phone: null,
            accountId: null,
            active: true,
          },
        ],
      }),
    { preconnect: originalFetch.preconnect },
  ) as typeof fetch
})
afterAll(() => {
  globalThis.fetch = originalFetch
})

test("a QA business can email its routed QA customer addresses", async () => {
  expect(
    await evaluateQaCustomerEmail(
      { recipient: "buyer@sample.qa.test", tenantDataClassification: "QA" },
      env,
    ),
  ).toEqual({ allowed: true, receiptKind: "qa_routed_email" })
})

test("a QA business never emails a real or unrouted address", async () => {
  for (const recipient of [
    "someone@gmail.com",
    "buyer@other.qa.test",
    "buyer@sample.qa.test.evil.com",
  ])
    expect(
      (
        await evaluateQaCustomerEmail(
          { recipient, tenantDataClassification: "QA" },
          env,
        )
      ).allowed,
    ).toBe(false)
})

test("a QA business sends nothing when the QA policy is unreachable", async () => {
  expect(
    (
      await evaluateQaCustomerEmail(
        { recipient: "buyer@sample.qa.test", tenantDataClassification: "QA" },
        { ...env, QA_POLICY_URL: undefined },
      )
    ).allowed,
  ).toBe(false)
})

test("live businesses are unaffected", async () => {
  expect(
    (
      await evaluateQaCustomerEmail(
        { recipient: "someone@gmail.com", tenantDataClassification: "LIVE" },
        env,
      )
    ).allowed,
  ).toBe(true)
})
