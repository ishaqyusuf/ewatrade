import { describe, expect, test } from "bun:test"
import {
  describeShoppingPriceAge,
  shoppingReceiptDifference,
  summarizeShoppingLines,
  unitPriceFromLineTotal,
} from "./money"

describe("shopping cart maths", () => {
  test("totals skip removed lines and count lines without a price", () => {
    expect(
      summarizeShoppingLines([
        { quantity: 2, unitPriceMinor: 120_000 },
        { quantity: 1, unitPriceMinor: null },
        { quantity: 3, unitPriceMinor: 50_000, removedAt: new Date() },
        { quantity: 4, unitPriceMinor: 25_000 },
      ]),
    ).toEqual({
      lineCount: 3,
      itemCount: 7,
      pricedTotalMinor: 340_000,
      missingPriceLineCount: 1,
    })
  })

  test("receipt difference is receipt minus cart", () => {
    expect(shoppingReceiptDifference(340_000, 350_000)).toBe(10_000)
    expect(shoppingReceiptDifference(340_000, 340_000)).toBe(0)
    expect(shoppingReceiptDifference(340_000, 330_000)).toBe(-10_000)
  })

  test("unit price from a line total rounds; bad input is refused", () => {
    expect(unitPriceFromLineTotal(1_000, 3)).toBe(333)
    expect(unitPriceFromLineTotal(90_000, 2)).toBe(45_000)
    expect(() => unitPriceFromLineTotal(100, 0)).toThrow()
    expect(() => unitPriceFromLineTotal(-1, 1)).toThrow()
  })

  test("price age marks prices older than 60 days as stale", () => {
    const now = new Date("2026-12-07T12:00:00Z")
    expect(
      describeShoppingPriceAge(new Date("2026-11-23T12:00:00Z"), now),
    ).toEqual({ ageDays: 14, stale: false })
    expect(
      describeShoppingPriceAge(new Date("2026-09-01T12:00:00Z"), now),
    ).toEqual({ ageDays: 97, stale: true })
    expect(describeShoppingPriceAge(new Date("2027-01-01"), now).ageDays).toBe(
      0,
    )
  })
})
