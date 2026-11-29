import { describe, expect, test } from "bun:test"
import {
  type StorefrontLifecycleFacts,
  storefrontLifecycle,
  storefrontLifecycleDraftText,
  storefrontLifecycleEmailKind,
  storefrontLifecycleStepIndex,
  storefrontWhatsAppUrl,
} from "./lifecycle"

const base: StorefrontLifecycleFacts = {
  requestStatus: "SUBMITTED",
  quoteStatus: null,
  order: null,
  link: null,
  reportStatus: null,
  readyAt: null,
  cancelledAt: null,
}
const confirmed = (
  patch: Partial<StorefrontLifecycleFacts> = {},
  order: { status?: string; paymentStatus?: string } = {},
) =>
  storefrontLifecycle({
    ...base,
    requestStatus: "CONFIRMED",
    order: { status: "CONFIRMED", paymentStatus: "PENDING", ...order },
    ...patch,
  })

describe("storefront lifecycle", () => {
  test("before approval", () => {
    expect(storefrontLifecycle(base)).toBe("submitted")
    expect(
      storefrontLifecycle({ ...base, requestStatus: "NEEDS_INFORMATION" }),
    ).toBe("needs_information")
    expect(storefrontLifecycle({ ...base, requestStatus: "DECLINED" })).toBe(
      "declined",
    )
    expect(storefrontLifecycle({ ...base, requestStatus: "WITHDRAWN" })).toBe(
      "withdrawn",
    )
    expect(storefrontLifecycle({ ...base, quoteStatus: "ISSUED" })).toBe(
      "quoted",
    )
  })

  test("approved, then payment", () => {
    expect(confirmed()).toBe("approved")
    expect(confirmed({ link: { closedAt: null } })).toBe("awaiting_payment")
    expect(confirmed({ link: { closedAt: new Date() } })).toBe("approved")
    expect(
      confirmed({ link: { closedAt: null }, reportStatus: "SUBMITTED" }),
    ).toBe("payment_claimed")
    // A rejected claim returns to awaiting payment.
    expect(
      confirmed({ link: { closedAt: null }, reportStatus: "NOT_RECEIVED" }),
    ).toBe("awaiting_payment")
    expect(
      confirmed(
        { link: { closedAt: null }, reportStatus: "CONFIRMED" },
        { paymentStatus: "PAID" },
      ),
    ).toBe("paid")
  })

  test("ready, completed and cancelled win in order", () => {
    expect(confirmed({ readyAt: new Date() })).toBe("ready")
    expect(confirmed({ readyAt: new Date() }, { paymentStatus: "PAID" })).toBe(
      "ready",
    )
    expect(confirmed({ readyAt: new Date() }, { status: "COMPLETED" })).toBe(
      "completed",
    )
    expect(confirmed({}, { status: "CANCELLED" })).toBe("cancelled")
    expect(confirmed({ cancelledAt: new Date() })).toBe("cancelled")
    expect(
      storefrontLifecycle({ ...base, cancelledAt: new Date().toISOString() }),
    ).toBe("cancelled")
  })

  test("timeline position", () => {
    expect(storefrontLifecycleStepIndex("submitted")).toBe(0)
    expect(storefrontLifecycleStepIndex("needs_information")).toBe(0)
    expect(storefrontLifecycleStepIndex("payment_claimed")).toBe(3)
    expect(storefrontLifecycleStepIndex("completed")).toBe(6)
    expect(storefrontLifecycleStepIndex("declined")).toBe(-1)
  })

  test("email kind per status", () => {
    expect(storefrontLifecycleEmailKind({ status: "submitted" })).toBe(
      "request_received",
    )
    expect(
      storefrontLifecycleEmailKind({
        status: "awaiting_payment",
        claimRejected: true,
      }),
    ).toBe("payment_claim_rejected")
    expect(
      storefrontLifecycleEmailKind({ status: "ready", fulfilment: "delivery" }),
    ).toBe("out_for_delivery")
    expect(storefrontLifecycleEmailKind({ status: "ready" })).toBe(
      "ready_for_pickup",
    )
    expect(storefrontLifecycleEmailKind({ status: "withdrawn" })).toBeNull()
  })

  test("drafts carry the receipt link and reason", () => {
    const facts = {
      kind: "order" as const,
      businessName: "Adaeze Styles",
      customerName: "Ngozi Okafor",
      reference: "R-ABC123",
      lines: [{ name: "Ankara dress", quantity: "2" }],
      order: {
        orderNumber: "ORD-1",
        totalMinor: 2_500_000,
        balanceMinor: 2_500_000,
        currencyCode: "NGN",
      },
      receiptUrl: "https://shop.example/receipt/token",
    }
    const pay = storefrontLifecycleDraftText({
      ...facts,
      status: "awaiting_payment",
    })
    expect(pay).toContain("Hello Ngozi")
    expect(pay).toContain("https://shop.example/receipt/token")
    expect(pay).toContain("I've paid")
    const expired = storefrontLifecycleDraftText({
      ...facts,
      status: "awaiting_payment",
      paymentExpired: true,
    })
    expect(expired).toContain("have expired")
    expect(expired).toContain("new ones shortly")
    expect(expired).not.toContain("I've paid")
    expect(expired).toContain("https://shop.example/receipt/token")
    const cancelled = storefrontLifecycleDraftText({
      ...facts,
      status: "cancelled",
      reason: "Out of stock.",
    })
    expect(cancelled).toContain("Out of stock.")
    expect(storefrontWhatsAppUrl("+2348031234567", "hi")).toBe(
      "https://wa.me/2348031234567?text=hi",
    )
    expect(storefrontWhatsAppUrl("123", "hi")).toBeNull()
  })
})
