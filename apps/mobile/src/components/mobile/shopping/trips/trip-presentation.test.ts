import { describe, expect, it } from "bun:test"

import {
  describeTripEvent,
  formatTripWhen,
  tripSpendMinor,
  tripStatusPill,
} from "./trip-presentation"

describe("tripStatusPill", () => {
  it("names each status", () => {
    expect(
      tripStatusPill({ status: "OPEN", differenceMinor: null }, "NGN"),
    ).toEqual({
      label: "Shopping",
      tone: "info",
    })
    expect(
      tripStatusPill(
        { status: "AWAITING_RECEIPT", differenceMinor: null },
        "NGN",
      ),
    ).toEqual({ label: "Needs receipt", tone: "warn" })
    expect(
      tripStatusPill({ status: "RECONCILED", differenceMinor: 0 }, "NGN"),
    ).toEqual({
      label: "Saved",
      tone: "ok",
    })
    expect(
      tripStatusPill(
        { status: "RECONCILED", differenceMinor: -145_000 },
        "NGN",
      ),
    ).toEqual({ label: "₦1,450 off", tone: "warn" })
  })
})

describe("tripSpendMinor", () => {
  it("uses the receipt once saved", () => {
    expect(
      tripSpendMinor({
        status: "RECONCILED",
        receiptTotalMinor: 500,
        pricedTotalMinor: 400,
      }),
    ).toBe(500)
    expect(
      tripSpendMinor({
        status: "AWAITING_RECEIPT",
        receiptTotalMinor: null,
        pricedTotalMinor: 400,
      }),
    ).toBe(400)
    expect(
      tripSpendMinor({
        status: "CANCELLED",
        receiptTotalMinor: null,
        pricedTotalMinor: 400,
      }),
    ).toBe(0)
  })
})

describe("formatTripWhen", () => {
  const now = new Date(2026, 11, 7, 15, 0)
  it("says today and yesterday", () => {
    expect(formatTripWhen(new Date(2026, 11, 7, 11, 20), now)).toBe(
      "Today, 11:20 am",
    )
    expect(formatTripWhen(new Date(2026, 11, 6, 16, 5), now)).toBe(
      "Yesterday, 4:05 pm",
    )
    expect(formatTripWhen(new Date(2026, 11, 3, 9, 12), now)).toBe(
      "3 Dec, 9:12 am",
    )
  })
})

describe("describeTripEvent", () => {
  it("summarises a reconcile and a reopen", () => {
    expect(
      describeTripEvent(
        {
          kind: "RECONCILED",
          detail: {
            receiptTotalMinor: 1_094_500,
            differenceMinor: 14_500,
            changes: [{}, {}],
          },
        },
        "NGN",
      ),
    ).toEqual({
      title: "Receipt saved",
      sub: "Receipt ₦10,945 · +₦145 difference · 2 lines changed",
    })
    expect(
      describeTripEvent(
        {
          kind: "REOPENED",
          detail: {
            reason: "Wrong rice price",
            previous: { receiptTotalMinor: 500_000 },
          },
        },
        "NGN",
      ),
    ).toEqual({
      title: "Reopened by the owner",
      sub: "“Wrong rice price” · was ₦5,000",
    })
  })
  it("leaves cart edits out", () => {
    expect(
      describeTripEvent({ kind: "LINE_CHANGED", detail: null }, "NGN"),
    ).toBeNull()
  })
})
