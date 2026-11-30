import { expect, test } from "bun:test"
import { shipmentLineProgress } from "./shipment-line-progress"

const line = (expected: string, received: string, outstanding: string) => ({
  expectedQuantity: expected,
  receivedQuantity: received,
  outstandingQuantity: outstanding,
})

test("open shipments show what is still to come", () => {
  expect(shipmentLineProgress(line("8", "0", "8"), false)).toBe("8 expected")
  expect(shipmentLineProgress(line("4", "3", "1"), false)).toBe(
    "3 of 4 in · 1 to come",
  )
  expect(shipmentLineProgress(line("50", "50", "0"), false)).toBe("50 of 50 in")
})

test("closed-short and cancelled shipments say what won't arrive", () => {
  expect(shipmentLineProgress(line("8", "0", "8"), true)).toBe("8 won’t arrive")
  expect(shipmentLineProgress(line("4", "3", "1"), true)).toBe(
    "3 of 4 in · 1 won’t arrive",
  )
  expect(shipmentLineProgress(line("6", "6", "0"), true)).toBe("6 of 6 in")
})
