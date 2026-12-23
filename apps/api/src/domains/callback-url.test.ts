import { describe, expect, test } from "bun:test"

import { buildDomainCheckoutCallbackUrl } from "./callback-url"

describe("domain checkout callback URLs", () => {
  test("restores dashboard registration progress after Paystack", () => {
    expect(
      buildDomainCheckoutCallbackUrl({
        baseUrl: "https://app.ewatrade.com/settings/domains",
        domainOrderId: "order_1",
      }),
    ).toBe(
      "https://app.ewatrade.com/settings/domains?domainOrderId=order_1&domainMode=progress",
    )
  })

  test("keeps onboarding checkout on the website with its intent", () => {
    const url = new URL(
      buildDomainCheckoutCallbackUrl({
        baseUrl: "https://dash.ewatrade.com/setup/domain",
        domainOrderId: "order_1",
        intentId: "intent_1",
      }),
    )
    expect(url.searchParams.get("domainOrderId")).toBe("order_1")
    expect(url.searchParams.get("intent")).toBe("intent_1")
    expect(url.searchParams.has("domainMode")).toBe(false)
  })

  test("rejects an app callback even if supplied by old configuration", () => {
    for (const intentId of [undefined, "intent_1"]) {
      expect(() =>
        buildDomainCheckoutCallbackUrl({
          baseUrl: "ewatrade://domain-management-modal",
          domainOrderId: "order_1",
          intentId,
        }),
      ).toThrow("website callback")
    }
  })
})
