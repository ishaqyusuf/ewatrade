import { expect, test } from "bun:test"
import {
  exactLineTotalMinor,
  parseMoneyInput,
  requestDraftText,
  requestFilterFor,
  requestStatus,
  whatsAppDraftUrl,
} from "./website-requests-model"

test("requests land in the list that needs the next step", () => {
  expect(requestFilterFor({ stage: "received" })).toBe("needs_action")
  expect(requestFilterFor({ stage: "needs_information" })).toBe("needs_action")
  expect(requestFilterFor({ stage: "quoted" })).toBe("awaiting_payment")
  expect(
    requestFilterFor({ stage: "confirmed", paymentStatus: "UNPAID" }),
  ).toBe("awaiting_payment")
  expect(
    requestFilterFor({
      stage: "confirmed",
      paymentStatus: "UNPAID",
      paymentToCheck: true,
    }),
  ).toBe("needs_action")
  expect(requestFilterFor({ stage: "ready", paymentStatus: "PAID" })).toBe(
    "paid",
  )
  expect(requestFilterFor({ stage: "completed", paymentStatus: "PAID" })).toBe(
    "done",
  )
  expect(requestFilterFor({ stage: "declined" })).toBe("done")
})

test("status pill names the payment state once approved", () => {
  expect(requestStatus({ stage: "received" }).label).toBe("New")
  expect(
    requestStatus({ stage: "confirmed", paymentStatus: "PARTIALLY_PAID" })
      .label,
  ).toBe("Part paid")
  expect(
    requestStatus({
      stage: "confirmed",
      paymentStatus: "UNPAID",
      paymentToCheck: true,
    }).label,
  ).toBe("Payment to check")
})

test("money input and exact line totals", () => {
  expect(parseMoneyInput("1,500")).toBe(150_000)
  expect(parseMoneyInput("12.5")).toBe(1250)
  expect(parseMoneyInput("abc")).toBeNull()
  expect(exactLineTotalMinor(150_000, "2")).toBe(300_000)
  expect(exactLineTotalMinor(333, "0.5")).toBeNull()
})

test("WhatsApp draft carries the payment link and opens at the saved number", () => {
  const text = requestDraftText({
    businessName: "Adaeze Styles",
    customerName: "Ngozi Okafor",
    reference: "SR-1",
    kind: "order",
    stage: "confirmed",
    fulfilment: "delivery",
    lines: [{ name: "Ankara dress", quantity: "1" }],
    order: {
      orderNumber: "ORD-9",
      totalMinor: 2_000_000,
      deliveryFeeMinor: 150_000,
      balanceMinor: 2_000_000,
      currencyCode: "NGN",
      paymentStatus: "UNPAID",
    },
    paymentUrl: "https://pay.example/abc",
  })
  expect(text).toStartWith("Hello Ngozi, this is Adaeze Styles.")
  expect(text).toContain("Pay here: https://pay.example/abc")
  expect(text).not.toContain("We'll send payment details next.")
  expect(whatsAppDraftUrl("+2348031234567", "Hi")).toBe(
    "https://wa.me/2348031234567?text=Hi",
  )
  expect(whatsAppDraftUrl("0803", "Hi")).toBeNull()
})
