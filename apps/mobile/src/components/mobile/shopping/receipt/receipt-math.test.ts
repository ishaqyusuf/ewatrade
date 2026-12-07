import { describe, expect, it } from "bun:test"

import {
  type ReceiptCartLine,
  buildReconcileLines,
  describeReceiptDifference,
  effectiveReceiptLine,
  formatShoppingMoney,
  orderReceiptLines,
  receiptSaveAction,
  summarizeReceipt,
  unitPriceFromLineTotal,
} from "./receipt-math"

const lines: ReceiptCartLine[] = [
  { id: "known", quantity: 2, unitPriceMinor: 120_000 },
  { id: "missing-a", quantity: 3, unitPriceMinor: null },
  { id: "shelf", quantity: 1, unitPriceMinor: 450_000 },
  { id: "missing-b", quantity: 1, unitPriceMinor: null },
]

describe("unitPriceFromLineTotal", () => {
  it("splits evenly", () => {
    expect(unitPriceFromLineTotal(360_000, 3)).toBe(120_000)
  })
  it("rounds half up like the server", () => {
    expect(unitPriceFromLineTotal(100_000, 3)).toBe(33_333)
    expect(unitPriceFromLineTotal(200_000, 3)).toBe(66_667)
    expect(unitPriceFromLineTotal(5, 2)).toBe(3)
  })
  it("refuses bad input", () => {
    expect(() => unitPriceFromLineTotal(-1, 1)).toThrow()
    expect(() => unitPriceFromLineTotal(100, 0)).toThrow()
  })
})

describe("effectiveReceiptLine", () => {
  it("keeps the cart line when nothing was typed", () => {
    expect(effectiveReceiptLine(lines[0], undefined)).toEqual({
      quantity: 2,
      unitPriceMinor: 120_000,
      lineTotalMinor: 240_000,
      changed: false,
    })
  })
  it("uses a typed unit price", () => {
    const line = effectiveReceiptLine(lines[1], { mode: "each", amount: "800" })
    expect(line).toMatchObject({ unitPriceMinor: 80_000, changed: true })
    expect(line.lineTotalMinor).toBe(240_000)
  })
  it("splits a typed line total over the (corrected) quantity", () => {
    const line = effectiveReceiptLine(lines[1], {
      mode: "line",
      amount: "1,000",
      quantity: 3,
    })
    expect(line.unitPriceMinor).toBe(33_333)
    // Rounding remainder: 99,999 shown, 100,000 on the receipt.
    expect(line.lineTotalMinor).toBe(99_999)
  })
  it("applies a corrected quantity to the cart price", () => {
    const line = effectiveReceiptLine(lines[0], {
      mode: "each",
      amount: "",
      quantity: 3,
    })
    expect(line).toMatchObject({
      quantity: 3,
      unitPriceMinor: 120_000,
      lineTotalMinor: 360_000,
      changed: true,
    })
  })
})

describe("orderReceiptLines", () => {
  it("puts missing prices first, in cart order", () => {
    expect(orderReceiptLines(lines).map((line) => line.id)).toEqual([
      "missing-a",
      "missing-b",
      "known",
      "shelf",
    ])
  })
})

describe("summarizeReceipt", () => {
  it("counts missing lines and holds the difference back", () => {
    expect(summarizeReceipt(lines, {}, 1_000_000)).toEqual({
      itemCount: 7,
      pricedTotalMinor: 690_000,
      missingCount: 2,
      differenceMinor: null,
    })
  })
  it("matches the receipt when every line is priced", () => {
    const draft = {
      "missing-a": { mode: "each" as const, amount: "800" },
      "missing-b": { mode: "line" as const, amount: "1,500" },
    }
    const summary = summarizeReceipt(lines, draft, 1_080_000)
    expect(summary).toEqual({
      itemCount: 7,
      pricedTotalMinor: 1_080_000,
      missingCount: 0,
      differenceMinor: 0,
    })
  })
  it("reports a positive difference when the till charged more", () => {
    const draft = {
      "missing-a": { mode: "each" as const, amount: "800" },
      "missing-b": { mode: "each" as const, amount: "1500" },
    }
    expect(summarizeReceipt(lines, draft, 1_094_500).differenceMinor).toBe(
      14_500,
    )
    expect(summarizeReceipt(lines, draft, 1_070_000).differenceMinor).toBe(
      -10_000,
    )
  })
  it("keeps the line-total rounding remainder in the difference", () => {
    const one: ReceiptCartLine[] = [
      { id: "a", quantity: 3, unitPriceMinor: null },
    ]
    const summary = summarizeReceipt(
      one,
      { a: { mode: "line", amount: "1000" } },
      100_000,
    )
    expect(summary.pricedTotalMinor).toBe(99_999)
    expect(summary.differenceMinor).toBe(1)
  })
})

describe("buildReconcileLines", () => {
  it("sends only changed lines, in the shape the server expects", () => {
    expect(
      buildReconcileLines(lines, {
        "missing-a": { mode: "each", amount: "800" },
        "missing-b": { mode: "line", amount: "1500" },
        known: { mode: "each", amount: "", quantity: 3 },
        shelf: { mode: "each", amount: "4500" },
      }),
    ).toEqual([
      { lineId: "known", quantity: 3 },
      { lineId: "missing-a", unitPriceMinor: 80_000 },
      { lineId: "missing-b", lineTotalMinor: 150_000 },
    ])
  })
})

describe("labels", () => {
  it("formats money without trailing zeros", () => {
    expect(formatShoppingMoney(120_000, "NGN")).toBe("₦1,200")
    expect(formatShoppingMoney(120_050, "NGN")).toBe("₦1,200.50")
    expect(formatShoppingMoney(-145_000, "NGN")).toBe("−₦1,450")
  })
  it("describes the difference", () => {
    expect(describeReceiptDifference(0, "NGN")).toBe("Matches the receipt")
    expect(describeReceiptDifference(145_000, "NGN")).toBe(
      "Receipt is ₦1,450 more",
    )
    expect(describeReceiptDifference(-5_000, "NGN")).toBe("Receipt is ₦50 less")
  })
  it("names the save action", () => {
    const summary = summarizeReceipt(lines, {}, null)
    expect(receiptSaveAction(summary, null, "NGN")).toEqual({
      label: "Enter 2 missing prices",
      enabled: false,
    })
    const priced = summarizeReceipt(
      lines,
      {
        "missing-a": { mode: "each", amount: "800" },
        "missing-b": { mode: "each", amount: "1500" },
      },
      null,
    )
    expect(receiptSaveAction(priced, null, "NGN").label).toBe(
      "Enter the receipt total",
    )
    const withTotal = summarizeReceipt(
      lines,
      {
        "missing-a": { mode: "each", amount: "800" },
        "missing-b": { mode: "each", amount: "1500" },
      },
      1_094_500,
    )
    expect(receiptSaveAction(withTotal, 1_094_500, "NGN")).toEqual({
      label: "Save with ₦145 difference",
      enabled: true,
    })
  })
})
