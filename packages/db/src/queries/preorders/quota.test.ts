import { describe, expect, test } from "bun:test"
import { PreorderError } from "./errors"
import {
  assertPreorderPlaces,
  effectivePreorderBookingStatus,
  preorderQuotaView,
} from "./quota"

const now = new Date("2026-12-11T12:00:00Z")
const item = {
  status: "OPEN" as const,
  minUnits: 50,
  maxUnits: 80,
  commitDeadline: new Date("2027-01-01T00:00:00Z"),
  lowPlacesThreshold: null,
}
const counts = (placed: number, active: number) => ({
  placedUnits: placed,
  heldUnits: placed - active,
  awaitingApprovalUnits: 0,
  awaitingPaymentUnits: 0,
  activeUnits: active,
  convertedUnits: 0,
  liveBookings: 1,
})

describe("preorder quota", () => {
  test("Gathering until the minimum counts verified units only", () => {
    expect(preorderQuotaView(item, counts(60, 32), now)).toMatchObject({
      state: "GATHERING",
      confirmedUnits: 32,
      placesLeft: 20,
      placesLow: false,
    })
    // 16 of 80 left is 20%: low places show.
    expect(preorderQuotaView(item, counts(64, 32), now).placesLow).toBe(true)
    expect(preorderQuotaView(item, counts(60, 50), now).state).toBe("CONFIRMED")
  })

  test("Fully booked at the maximum, even past the deadline", () => {
    const view = preorderQuotaView(
      item,
      counts(80, 10),
      new Date("2027-02-01T00:00:00Z"),
    )
    expect(view.state).toBe("FULLY_BOOKED")
    expect(view.placesLow).toBe(false)
    expect(() => assertPreorderPlaces(view, 1)).toThrow(PreorderError)
  })

  test("deadline and closed items refuse bookings; quantity is capped by places", () => {
    expect(
      preorderQuotaView(item, counts(1, 0), new Date("2027-01-02T00:00:00Z"))
        .state,
    ).toBe("DEADLINE_PASSED")
    expect(
      preorderQuotaView({ ...item, status: "CLOSED" }, counts(1, 0), now).state,
    ).toBe("CLOSED")
    const view = preorderQuotaView(item, counts(78, 0), now)
    expect(() => assertPreorderPlaces(view, 3)).toThrow("Only 2 places")
    expect(() => assertPreorderPlaces(view, 2)).not.toThrow()
  })

  test("no minimum means confirmed; no maximum means unlimited", () => {
    const open = { ...item, minUnits: null, maxUnits: null }
    expect(preorderQuotaView(open, counts(5, 0), now)).toMatchObject({
      state: "CONFIRMED",
      placesLeft: null,
      placesLow: false,
    })
  })

  test("a lapsed hold reads as expired", () => {
    expect(
      effectivePreorderBookingStatus(
        { status: "HELD", holdExpiresAt: new Date("2026-12-11T11:59:59Z") },
        now,
      ),
    ).toBe("EXPIRED")
    expect(
      effectivePreorderBookingStatus(
        { status: "HELD", holdExpiresAt: new Date("2026-12-11T12:00:01Z") },
        now,
      ),
    ).toBe("HELD")
  })
})
