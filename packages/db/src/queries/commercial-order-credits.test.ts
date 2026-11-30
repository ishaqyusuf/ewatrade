import { expect, test } from "bun:test"
import {
  cancelledWorkValueMinor,
  returnedValueMinor,
} from "./commercial-order-credits"

test("returned value follows each line's own total, pro rata", () => {
  expect(
    returnedValueMinor([
      { quantity: "50", totalMinor: 4250000, returned: "2" },
      { quantity: "2", totalMinor: 2800000, returned: "1" },
    ]),
  ).toBe(170000 + 1400000)
  // Order-priced or discounted lines still split their total evenly.
  expect(
    returnedValueMinor([{ quantity: "3", totalMinor: 1000, returned: "1" }]),
  ).toBe(333)
  expect(
    returnedValueMinor([
      { quantity: "12.4", totalMinor: 3720000, returned: "0" },
    ]),
  ).toBe(0)
})

test("cancelled work takes off its share of the charged line", () => {
  expect(
    cancelledWorkValueMinor({
      lineQuantity: "3",
      lineTotalMinor: 300_000,
      cancelledQuantity: "3",
    }),
  ).toBe(300_000)
  // A split job cancels only its own allocation.
  expect(
    cancelledWorkValueMinor({
      lineQuantity: "2",
      lineTotalMinor: 200_000,
      cancelledQuantity: "1",
    }),
  ).toBe(100_000)
  expect(
    cancelledWorkValueMinor({
      lineQuantity: "3",
      lineTotalMinor: 1000,
      cancelledQuantity: "1",
    }),
  ).toBe(333)
  // Never more than the line, never for nothing.
  expect(
    cancelledWorkValueMinor({
      lineQuantity: "1",
      lineTotalMinor: 5000,
      cancelledQuantity: "4",
    }),
  ).toBe(5000)
  expect(
    cancelledWorkValueMinor({
      lineQuantity: "1",
      lineTotalMinor: 5000,
      cancelledQuantity: "0",
    }),
  ).toBe(0)
})
