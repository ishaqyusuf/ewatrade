import { describe, expect, test } from "bun:test"
import {
  type CatalogEntry,
  type LocalLine,
  type LocalProduct,
  applyLocalCommand,
  describePriceAge,
  formatShoppingMinor,
  missingPriceText,
  resolveScan,
  summarizeCart,
} from "./cart-model"

const product = (over: Partial<LocalProduct> = {}): LocalProduct => ({
  productId: null,
  clientProductId: null,
  barcode: null,
  name: null,
  photoId: null,
  localPhotoId: null,
  ...over,
})

const line = (over: Partial<LocalLine>): LocalLine => ({
  clientLineId: "line-0001",
  product: product(),
  quantity: 1,
  unitPriceMinor: null,
  priceSource: "MISSING",
  removed: false,
  addedAt: 0,
  ...over,
})

const DAY = 24 * 60 * 60_000

describe("summarizeCart", () => {
  test("totals priced lines and counts lines without a price", () => {
    const summary = summarizeCart([
      line({ clientLineId: "a", quantity: 2, unitPriceMinor: 685_000 }),
      line({ clientLineId: "b", quantity: 4, unitPriceMinor: 125_000 }),
      line({ clientLineId: "c", quantity: 1, unitPriceMinor: null }),
      line({ clientLineId: "d", quantity: 3, unitPriceMinor: null }),
      line({
        clientLineId: "e",
        quantity: 5,
        unitPriceMinor: 1,
        removed: true,
      }),
    ])
    expect(summary).toEqual({
      lineCount: 4,
      itemCount: 10,
      pricedTotalMinor: 2 * 685_000 + 4 * 125_000,
      missingPriceLineCount: 2,
    })
    expect(missingPriceText(summary)).toBe("+ 2 items without price")
  })

  test("says when the cart is empty or fully priced", () => {
    expect(missingPriceText(summarizeCart([]))).toBe("Nothing in the cart yet")
    expect(
      missingPriceText(summarizeCart([line({ unitPriceMinor: 100 })])),
    ).toBe("Every item has a price")
    expect(missingPriceText(summarizeCart([line({})]))).toBe(
      "+ 1 item without price",
    )
  })
})

describe("applyLocalCommand", () => {
  const milk = product({ productId: "p1", barcode: "6154000034572" })

  test("add uses the remembered price, a shelf price wins over it", () => {
    const known = applyLocalCommand(
      [],
      {
        kind: "add",
        commandId: "cmd-00001",
        clientLineId: "line-0001",
        quantity: 2,
        productId: "p1",
      },
      { now: 1, product: milk, knownPriceMinor: 685_000 },
    )
    expect(known[0]).toMatchObject({
      quantity: 2,
      unitPriceMinor: 685_000,
      priceSource: "KNOWN",
    })
    const shelf = applyLocalCommand(
      [],
      {
        kind: "add",
        commandId: "cmd-00002",
        clientLineId: "line-0002",
        quantity: 1,
        productId: "p1",
        shelfPriceMinor: 700_000,
      },
      { now: 1, product: milk, knownPriceMinor: 685_000 },
    )
    expect(shelf[0]).toMatchObject({
      unitPriceMinor: 700_000,
      priceSource: "SHELF",
    })
  })

  test("adding a product already in the cart adds to that line", () => {
    const first = applyLocalCommand(
      [],
      {
        kind: "add",
        commandId: "cmd-00001",
        clientLineId: "line-0001",
        quantity: 1,
        productId: "p1",
      },
      { now: 1, product: milk, knownPriceMinor: null },
    )
    const again = applyLocalCommand(
      first,
      {
        kind: "add",
        commandId: "cmd-00002",
        clientLineId: "line-0002",
        quantity: 2,
        productId: "p1",
      },
      { now: 2, product: milk, knownPriceMinor: null },
    )
    expect(again).toHaveLength(1)
    expect(again[0]).toMatchObject({
      clientLineId: "line-0001",
      quantity: 3,
      priceSource: "MISSING",
    })
  })

  test("increment, set price, remove and restore", () => {
    let lines = [
      line({ quantity: 2, unitPriceMinor: 100, priceSource: "KNOWN" }),
    ]
    lines = applyLocalCommand(
      lines,
      {
        kind: "increment",
        commandId: "c1-000000",
        clientLineId: "line-0001",
        by: -5,
      },
      { now: 1 },
    )
    expect(lines[0].quantity).toBe(1)
    lines = applyLocalCommand(
      lines,
      {
        kind: "setPrice",
        commandId: "c2-000000",
        clientLineId: "line-0001",
        shelfPriceMinor: null,
      },
      { now: 1 },
    )
    expect(lines[0]).toMatchObject({
      unitPriceMinor: null,
      priceSource: "MISSING",
    })
    lines = applyLocalCommand(
      lines,
      { kind: "remove", commandId: "c3-000000", clientLineId: "line-0001" },
      { now: 1 },
    )
    expect(summarizeCart(lines).lineCount).toBe(0)
    lines = applyLocalCommand(
      lines,
      { kind: "restore", commandId: "c4-000000", clientLineId: "line-0001" },
      { now: 1 },
    )
    expect(summarizeCart(lines).lineCount).toBe(1)
  })
})

describe("price age", () => {
  const now = Date.parse("2026-12-07T12:00:00Z")
  test("labels and the 60-day stale rule", () => {
    expect(describePriceAge(new Date(now - 2 * 60_000), now).label).toBe(
      "today",
    )
    expect(describePriceAge(new Date(now - 15 * DAY), now)).toEqual({
      ageDays: 15,
      stale: false,
      label: "2 weeks ago",
    })
    expect(describePriceAge(new Date(now - 60 * DAY), now).stale).toBe(false)
    expect(describePriceAge(new Date(now - 61 * DAY), now)).toMatchObject({
      stale: true,
      label: "2 months ago",
    })
  })
})

describe("resolveScan", () => {
  const entry: CatalogEntry = {
    ...product({
      productId: "p9",
      barcode: "5053827102385",
      name: "Corn Flakes",
    }),
    latestPrice: null,
  }
  test("cart first, then the price book, else unknown", () => {
    const carted = line({ product: product({ barcode: "111" }) })
    expect(resolveScan(" 111 ", [carted], [entry]).kind).toBe("inCart")
    expect(resolveScan("5053827102385", [carted], [entry])).toEqual({
      kind: "known",
      entry,
    })
    expect(resolveScan("999", [carted], [entry])).toEqual({
      kind: "unknown",
      barcode: "999",
    })
    expect(resolveScan("111", [{ ...carted, removed: true }], []).kind).toBe(
      "unknown",
    )
  })
})

test("formatShoppingMinor drops .00", () => {
  expect(formatShoppingMinor(4_240_000, "NGN")).toBe("₦42,400")
  expect(formatShoppingMinor(123_450, "NGN")).toBe("₦1,234.50")
  expect(formatShoppingMinor(-5_000, "USD")).toBe("-$50")
})
