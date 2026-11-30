import { describe, expect, test } from "bun:test"

import { isDomainCheckoutStarted } from "./checkout-reuse"

describe("domain checkout retry", () => {
  test("starts payment only for a new order without a checkout", () => {
    expect(
      isDomainCheckoutStarted({ checkoutUrl: null, paymentStatus: "CREATED" }),
    ).toBe(false)
  })

  test("reuses the checkout Paystack already returned", () => {
    expect(
      isDomainCheckoutStarted({
        checkoutUrl: "https://checkout.paystack.com/abc",
        paymentStatus: "PENDING",
      }),
    ).toBe(true)
  })

  test("never re-initializes an order that is paid or refunding", () => {
    for (const paymentStatus of ["PAID", "REFUND_PENDING", "REFUNDED"]) {
      expect(
        isDomainCheckoutStarted({ checkoutUrl: null, paymentStatus }),
      ).toBe(true)
    }
  })
})
