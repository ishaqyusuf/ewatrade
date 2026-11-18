import { describe, expect, test } from "bun:test"
import { moneyAccountCreateQuestion } from "./money-account-create"
import {
  readableReceiptName,
  receiptAccountLabel,
  receiptDate,
  receiptSourceLine,
  receiptSourceSchema,
} from "./receipt-source"

const now = new Date("2026-11-18T10:00:00.000Z")
const lagos = "Africa/Lagos"
// 8:42 am in Lagos today.
const printed = "2026-11-18T07:42:00.000Z"

describe("receipt source", () => {
  test("source line names the caption only when it added facts", () => {
    expect(receiptSourceLine({})).toBe("Read from the receipt.")
    expect(receiptSourceLine({ caption: true })).toBe(
      "Read from the receipt and your caption.",
    )
  })
  test("21o the receipt's own time; 21p the caption's day with the receipt's struck", () => {
    expect(receiptDate({}, printed, lagos, now)).toEqual({
      value: "Today, 8:42 am",
    })
    expect(
      receiptDate(
        { receiptAt: printed },
        "2026-11-17T11:00:00.000Z",
        lagos,
        now,
      ),
    ).toEqual({
      value: "Yesterday, 17 Nov",
      receipt: "Receipt says Today, 8:42 am",
    })
    // Same day: nothing struck.
    expect(receiptDate({ receiptAt: printed }, printed, lagos, now)).toEqual({
      value: "Today",
    })
    // Typed drafts keep the plain day.
    expect(receiptDate(undefined, printed, lagos, now)).toEqual({
      value: "Today",
    })
  })
  test("printed accounts are masked; names are readable", () => {
    expect(receiptAccountLabel("Zenith Bank Plc", "2210452210")).toBe(
      "Zenith ··2210",
    )
    expect(receiptAccountLabel("PALMPAY", "803****4567")).toBe("Palmpay ··4567")
    expect(receiptAccountLabel("Zenith", "101****678")).toBe("Zenith ··678")
    expect(receiptAccountLabel(null, null)).toBeUndefined()
    expect(readableReceiptName("ALAJA BABATUNDE")).toBe("Alaja Babatunde")
    expect(readableReceiptName("Ada O'Neil")).toBe("Ada O'Neil")
  })
  test("the schema is strict and never holds a full number field", () => {
    expect(
      receiptSourceSchema.safeParse({ attachmentId: "a", number: "1" }).success,
    ).toBe(false)
  })
  test("21r asks the balance before the receipt's money", () => {
    expect(
      moneyAccountCreateQuestion({
        action: "money_account_create",
        name: "Ada PalmPay",
        kind: "MOBILE_MONEY",
        bankName: "PalmPay",
        accountNumber: "8031234567",
        thenMove: {
          amountMinor: 3_000_000,
          receipt: { attachmentId: "a", account: "PalmPay ··4567" },
        },
      })?.question,
    ).toBe(
      "How much was in PalmPay ··4567 before this ₦30,000.00? Send 0 if it was empty.",
    )
  })
})
