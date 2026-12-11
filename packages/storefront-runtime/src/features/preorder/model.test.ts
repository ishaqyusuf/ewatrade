import { expect, test } from "bun:test"
import {
  type StorefrontPreorderFactsView,
  preorderScheduleFor,
  preorderStatus,
} from "./model"

const facts: StorefrontPreorderFactsView = {
  preorderItemId: "item",
  offeringId: "offering",
  itemName: "8L Digital Air Fryer",
  optionName: "Default",
  currencyCode: "NGN",
  unitPriceMinor: 8_500_000,
  shippingMode: "FIXED",
  unitShippingMinor: 950_000,
  shippingDueDate: null,
  paymentMode: "PAY_TO_BOOK",
  holdHours: 24,
  commitDeadline: "2026-12-20T17:00:00.000Z",
  state: "GATHERING",
  minUnits: 50,
  confirmedUnits: 32,
  placesLeft: null,
  acceptingBookings: true,
  plan: {
    id: "plan",
    kind: "PLAN",
    valueMode: "PERCENT",
    rows: [
      { position: 1, dueKind: "AT_BOOKING", dueDate: null, value: "30" },
      { position: 2, dueKind: "DATE", dueDate: "2027-01-15", value: "30" },
      { position: 3, dueKind: "DATE", dueDate: "2027-02-05", value: null },
    ],
  },
  termsText: "Terms",
  progress: { stage: null, updatedAt: null, estimatedArrivalAt: null },
}

test("plan amounts follow quantity; fixed shipping is due at booking", () => {
  const two = preorderScheduleFor(facts, 2)
  expect(two.lines.map((line) => line.amountMinor)).toEqual([
    5_100_000, 5_100_000, 6_800_000, 1_900_000,
  ])
  expect(two.nowMinor).toBe(7_000_000)
  expect(two.totalMinor).toBe(18_900_000)
  const three = preorderScheduleFor(facts, 3)
  expect(three.nowMinor).toBe(10_500_000)
})

test("shipping set later is not in the schedule yet", () => {
  const later = preorderScheduleFor(
    { ...facts, shippingMode: "LATER", unitShippingMinor: null },
    2,
  )
  expect(later.lines.some((line) => line.kind === "SHIPPING")).toBe(false)
  expect(later.totalMinor).toBe(17_000_000)
})

test("status wording", () => {
  expect(preorderStatus(facts)).toMatchObject({
    label: "Gathering",
    detail: "32 of 50 booked to start",
  })
  expect(preorderStatus({ ...facts, state: "CONFIRMED" }).label).toBe(
    "Confirmed",
  )
  expect(preorderStatus({ ...facts, state: "FULLY_BOOKED" }).label).toBe(
    "Fully booked",
  )
  expect(preorderStatus({ ...facts, state: "DEADLINE_PASSED" }).label).toBe(
    "Bookings closed",
  )
  expect(preorderStatus({ ...facts, minUnits: null }).label).toBe(
    "Open for preorder",
  )
})
