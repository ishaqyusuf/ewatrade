import { describe, expect, test } from "bun:test"
import { TRPCClientError } from "@trpc/client"
import {
  type CheckoutResult,
  type DomainIntent,
  checkoutView,
  claimFailureKeepsToken,
  connectionProblem,
  connectionStage,
  intentListState,
  intentNeedsPayment,
  settingsIntentParams,
} from "./model"

const naira = (amountMinor: number) => ({ amountMinor, currencyCode: "NGN" })
const result = (domain: string, purchasable = true) => ({
  domain,
  tld: domain.endsWith(".com.ng") ? ("com.ng" as const) : ("com" as const),
  available: purchasable,
  isPremium: false,
  purchasable,
  price: naira(940_000),
  renewal: naira(940_000),
})

function intent(overrides: Partial<DomainIntent> = {}): DomainIntent {
  return {
    attachedToStore: true,
    createdAt: "2026-12-05T10:00:00.000Z",
    domain: "mamaputkitchen.com.ng",
    id: "intent-1",
    isPremium: false,
    lastCheckedAt: null,
    order: null,
    paidAt: null,
    payLaterAt: null,
    source: "new_business",
    status: "AVAILABLE",
    storeId: "store-1",
    tld: "com.ng",
    ...overrides,
  } as DomainIntent
}

describe("checkout results", () => {
  test("every startCheckout result maps to one screen", () => {
    const cases: [CheckoutResult, string][] = [
      [
        {
          status: "checkout",
          domain: "a.com.ng",
          orderId: "o1",
          checkoutUrl: "https://checkout.paystack.com/x",
          amount: naira(940_000),
          reused: false,
        },
        "redirect",
      ],
      [{ status: "paid", domain: "a.com.ng", orderId: "o1" }, "paid"],
      [{ status: "offline", domain: "a.com.ng" }, "offline"],
      [
        {
          status: "taken",
          domain: "a.com.ng",
          suggestions: [result("a-shop.com.ng"), result("a-ng.com.ng", false)],
        },
        "taken",
      ],
      [
        { status: "unavailable", domain: "a.com.ng", reason: "premium" },
        "unavailable",
      ],
      [{ status: "needs_registrant", domain: "a.com.ng" }, "needs_registrant"],
      [{ status: "cancelled", domain: "a.com.ng" }, "cancelled"],
    ]
    for (const [input, kind] of cases)
      expect(checkoutView(input).kind).toBe(kind)
  })

  test("checkout redirects to Paystack's URL; taken keeps only purchasable matches", () => {
    expect(
      checkoutView({
        status: "checkout",
        domain: "a.com",
        orderId: "o",
        checkoutUrl: "https://checkout.paystack.com/abc",
        amount: naira(1),
        reused: true,
      }),
    ).toEqual({ kind: "redirect", url: "https://checkout.paystack.com/abc" })
    const taken = checkoutView({
      status: "taken",
      domain: "a.com.ng",
      suggestions: [result("a-shop.com.ng"), result("a-ng.com.ng", false)],
    })
    expect(
      taken.kind === "taken" && taken.suggestions.map((s) => s.domain),
    ).toEqual(["a-shop.com.ng"])
  })
})

describe("intent state", () => {
  test("open intents need payment unless paid, cancelled or saved for later", () => {
    expect(intentNeedsPayment(intent())).toBe(true)
    expect(intentNeedsPayment(intent({ status: "UNCHECKED" }))).toBe(true)
    expect(intentNeedsPayment(intent({ status: "PAID" }))).toBe(false)
    expect(intentNeedsPayment(intent({ status: "CANCELLED" }))).toBe(false)
    expect(
      intentNeedsPayment(intent({ payLaterAt: "2026-12-05T11:00:00.000Z" })),
    ).toBe(false)
    expect(intentNeedsPayment(null)).toBe(false)
  })

  test("list labels", () => {
    expect(intentListState(intent({ status: "UNCHECKED" })).label).toBe(
      "Waiting for check",
    )
    expect(intentListState(intent()).label).toBe("Ready to pay")
    expect(intentListState(intent({ status: "AWAITING_PAYMENT" })).label).toBe(
      "Ready to pay",
    )
    expect(intentListState(intent({ status: "PAID" })).canPay).toBe(false)
  })
})

describe("connection steps", () => {
  test("follow payment, registration and store connection", () => {
    expect(connectionStage({ paymentStatus: "PENDING" })).toBe(0)
    expect(
      connectionStage({ paymentStatus: "PAID", registrationStatus: "PENDING" }),
    ).toBe(1)
    expect(
      connectionStage({
        paymentStatus: "PAID",
        registrationStatus: "REGISTERED",
      }),
    ).toBe(2)
    expect(
      connectionStage({
        paymentStatus: "PAID",
        registrationStatus: "REGISTERED",
        connectionStatus: "DNS_CONFIGURING",
      }),
    ).toBe(2)
    expect(
      connectionStage({
        paymentStatus: "PAID",
        registrationStatus: "REGISTERED",
        connectionStatus: "VERIFYING",
      }),
    ).toBe(3)
    expect(
      connectionStage({
        paymentStatus: "PAID",
        registrationStatus: "REGISTERED",
        connectionStatus: "ACTIVE",
      }),
    ).toBe(5)
  })

  test("problems stop the animation", () => {
    expect(
      connectionProblem({
        paymentStatus: "REFUNDED",
        registrationStatus: "FAILED",
      }),
    ).toBe("refunded")
    expect(connectionProblem({ registrationStatus: "UNCERTAIN" })).toBe(
      "review",
    )
    expect(connectionProblem({ paymentStatus: "FAILED" })).toBe(
      "payment_failed",
    )
    expect(connectionProblem({ paymentStatus: "PAID" })).toBeNull()
  })
})

describe("incoming links", () => {
  test("settings link needs a well-formed token", () => {
    const token = "AbCdEfGhIjKlMnOpQrStUv"
    expect(
      settingsIntentParams(
        new URLSearchParams(`domain=Shop.com.ng&intent=${token}`),
      ),
    ).toEqual({ token, domain: "shop.com.ng" })
    expect(
      settingsIntentParams(new URLSearchParams("domain=shop.com&intent=bad")),
    ).toBeNull()
  })

  test("a server refusal drops the signup token; a network failure keeps it", () => {
    const refused = new TRPCClientError("used", {
      result: {
        error: {
          message: "used",
          code: -32009,
          data: { code: "CONFLICT", httpStatus: 409 },
        },
      },
    } as never)
    expect(claimFailureKeepsToken(refused)).toBe(false)
    expect(claimFailureKeepsToken(new TRPCClientError("fetch failed"))).toBe(
      true,
    )
    expect(claimFailureKeepsToken(new TypeError("offline"))).toBe(true)
  })
})
