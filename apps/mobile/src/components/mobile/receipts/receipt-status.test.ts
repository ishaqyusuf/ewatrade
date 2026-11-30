import { describe, expect, it } from "bun:test"
import { receiptPaymentStatus } from "./receipt-status"

describe("receiptPaymentStatus", () => {
  it("reads a settled order as Paid", () => {
    expect(
      receiptPaymentStatus({ balanceMinor: 0, receivedMinor: 6500000 }),
    ).toEqual({ label: "Paid", tone: "ok" })
  })
  it("reads a credit balance as Paid", () => {
    expect(
      receiptPaymentStatus({ balanceMinor: -100, receivedMinor: 100 }).label,
    ).toBe("Paid")
  })
  it("reads some money received as Part paid", () => {
    expect(
      receiptPaymentStatus({ balanceMinor: 2250000, receivedMinor: 2000000 }),
    ).toEqual({ label: "Part paid", tone: "warn" })
  })
  it("reads nothing received as Unpaid", () => {
    expect(
      receiptPaymentStatus({ balanceMinor: 1850000, receivedMinor: 0 }).label,
    ).toBe("Unpaid")
  })
})
