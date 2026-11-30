import { expect, test } from "bun:test"
import { goldenFixture } from "../golden-fixtures"
import { quickAddOption, requestAheadOption } from "./quick-add"

const product = () => {
  const base = goldenFixture("mixed-catalog").resources.catalog.items[0]
  if (!base) throw new Error("fixture has no items")
  return {
    ...base,
    kind: "PRODUCT" as const,
    options: [
      {
        id: "opt-1",
        name: "Standard",
        priceMinor: 1_500_000,
        currencyCode: "NGN",
        availability: null,
        stock: "in_stock" as const,
      },
    ],
  }
}

test("an orderable product adds now and never offers request ahead", () => {
  const item = product()
  expect(quickAddOption(item)).not.toBeNull()
  expect(requestAheadOption(item)).toBeNull()
})

test("an unavailable product offers request ahead only when the business allows it", () => {
  const base = product()
  const blocked = {
    ...base,
    storefrontPolicy: { unavailable: true, allowBookAhead: false },
  }
  expect(quickAddOption(blocked)).toBeNull()
  expect(requestAheadOption(blocked)).toBeNull()
  const ahead = {
    ...base,
    storefrontPolicy: { unavailable: true, allowBookAhead: true },
  }
  expect(quickAddOption(ahead)).toBeNull()
  expect(requestAheadOption(ahead)?.id).toBe(base.options[0]?.id)
})

test("services and price-on-request options never request ahead", () => {
  const base = product()
  const policy = { unavailable: true, allowBookAhead: true }
  expect(
    requestAheadOption({ ...base, kind: "SERVICE", storefrontPolicy: policy }),
  ).toBeNull()
  expect(
    requestAheadOption({
      ...base,
      storefrontPolicy: policy,
      options: base.options.map((option) => ({ ...option, priceMinor: null })),
    }),
  ).toBeNull()
})
