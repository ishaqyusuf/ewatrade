import { expect, test } from "bun:test"
import type { GeneralAction } from "@ewatrade/assistant/general/contracts"
import { draftReceipt, receiptSourceNote } from "./native-receipt-source"

const at = "2026-11-18T07:42:00.000Z"
const receipt = { attachmentId: "att_r1", account: "Zenith ··2210" }

test("payment out, transfer and new account drafts name the receipt they were read from", () => {
  expect(
    draftReceipt({
      action: "money_payment_out",
      amountMinor: 2_000_000,
      effectiveAt: at,
      receipt,
    } as GeneralAction),
  ).toEqual({ receipt, effectiveAt: at })
  expect(
    draftReceipt({
      action: "money_transfer_simple",
      attachmentIds: [],
      receipt,
    } as unknown as GeneralAction)?.receipt.attachmentId,
  ).toBe("att_r1")
  expect(
    draftReceipt({
      action: "money_account_create",
      name: "Ada PalmPay",
      thenMove: { amountMinor: 3_000_000, effectiveAt: at, receipt },
    } as GeneralAction),
  ).toEqual({ receipt, effectiveAt: at })
})

test("typed drafts have no receipt", () => {
  expect(
    draftReceipt({
      action: "money_payment_out",
      amountMinor: 2_000_000,
    } as GeneralAction),
  ).toBeUndefined()
  expect(
    draftReceipt({
      action: "money_account_create",
      name: "Till",
      thenMove: { amountMinor: 5_000 },
    } as GeneralAction),
  ).toBeUndefined()
  expect(
    draftReceipt({
      action: "sale_record",
      attachmentIds: ["att_photo"],
    } as unknown as GeneralAction),
  ).toBeUndefined()
})

test("the receipt's own time shows only when the caption moved the day", () => {
  const now = new Date("2026-11-18T12:00:00.000Z")
  expect(
    receiptSourceNote(
      { attachmentId: "a", caption: true, receiptAt: at },
      "2026-11-17T09:00:00.000Z",
      "Africa/Lagos",
      now,
    ),
  ).toEqual({
    source: "Read from the receipt and your caption.",
    receiptSays: "Receipt says Today, 8:42 am",
  })
  expect(
    receiptSourceNote({ attachmentId: "a" }, at, "Africa/Lagos", now),
  ).toEqual({ source: "Read from the receipt.", receiptSays: undefined })
  expect(receiptSourceNote({ attachmentId: "a" }, undefined)).toEqual({
    source: "Read from the receipt.",
    receiptSays: undefined,
  })
})
