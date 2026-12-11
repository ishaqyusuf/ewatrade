import { describe, expect, test } from "bun:test"
import {
  PreorderPlanError,
  buildPreorderSchedule,
  normalizePreorderPlan,
  preorderPlacesLow,
  preorderScheduleState,
} from "./preorders"

const today = "2026-12-11"

describe("preorder payment plan", () => {
  test("percent plan: 30% / 30% / balance on ₦50,000 × 2 plus fixed shipping", () => {
    const plan = normalizePreorderPlan(
      {
        kind: "PLAN",
        valueMode: "PERCENT",
        rows: [
          { dueKind: "AT_BOOKING", value: "30" },
          { dueKind: "DATE", dueDate: "2027-01-15", value: "30" },
          { dueKind: "DATE", dueDate: "2027-02-28", value: "99" },
        ],
      },
      { unitPriceMinor: 5_000_000, today },
    )
    expect(plan.rows[2]?.value).toBeNull()
    const lines = buildPreorderSchedule({
      plan,
      unitPriceMinor: 5_000_000,
      quantity: 2,
      unitShippingMinor: 500_000,
      shippingMode: "FIXED",
      shippingDueDate: null,
    })
    expect(lines.map((l) => [l.kind, l.amountMinor, l.atBooking])).toEqual([
      ["DEPOSIT", 3_000_000, true],
      ["INSTALMENT", 3_000_000, false],
      ["BALANCE", 4_000_000, false],
      ["SHIPPING", 1_000_000, true],
    ])
  })

  test("kobo rounding goes to the balance so totals always match", () => {
    const plan = normalizePreorderPlan(
      {
        kind: "PLAN",
        valueMode: "PERCENT",
        rows: [
          { dueKind: "AT_BOOKING", value: "33.33" },
          { dueKind: "DATE", dueDate: "2027-01-01", value: "33.33" },
          { dueKind: "DATE", dueDate: "2027-02-01" },
        ],
      },
      { unitPriceMinor: 1001, today },
    )
    for (const quantity of [1, 2, 3, 7, 13]) {
      const lines = buildPreorderSchedule({
        plan,
        unitPriceMinor: 1001,
        quantity,
        unitShippingMinor: null,
        shippingMode: "LATER",
        shippingDueDate: null,
      })
      expect(lines.reduce((s, l) => s + l.amountMinor, 0)).toBe(1001 * quantity)
      expect(lines.every((l) => l.amountMinor >= 0)).toBe(true)
    }
  })

  test("amount plan is per unit and scales with quantity", () => {
    const plan = normalizePreorderPlan(
      {
        kind: "PLAN",
        valueMode: "AMOUNT",
        rows: [
          { dueKind: "AT_BOOKING", value: "1000000" },
          { dueKind: "DATE", dueDate: "2027-03-01" },
        ],
      },
      { unitPriceMinor: 5_000_000, today },
    )
    const lines = buildPreorderSchedule({
      plan,
      unitPriceMinor: 5_000_000,
      quantity: 3,
      unitShippingMinor: null,
      shippingMode: "LATER",
      shippingDueDate: null,
    })
    expect(lines.map((l) => l.amountMinor)).toEqual([3_000_000, 12_000_000])
  })

  test("refuses plans that fill the price, go backwards or start in the past", () => {
    const base = { unitPriceMinor: 10_000, today }
    expect(() =>
      normalizePreorderPlan(
        {
          kind: "PLAN",
          valueMode: "PERCENT",
          rows: [
            { dueKind: "AT_BOOKING", value: "60" },
            { dueKind: "DATE", dueDate: "2027-01-01", value: "40" },
            { dueKind: "DATE", dueDate: "2027-02-01" },
          ],
        },
        base,
      ),
    ).toThrow(PreorderPlanError)
    expect(() =>
      normalizePreorderPlan(
        {
          kind: "PLAN",
          valueMode: "PERCENT",
          rows: [
            { dueKind: "AT_BOOKING", value: "10" },
            { dueKind: "DATE", dueDate: "2027-02-01", value: "10" },
            { dueKind: "DATE", dueDate: "2027-01-01" },
          ],
        },
        base,
      ),
    ).toThrow("go forward")
    expect(() =>
      normalizePreorderPlan(
        {
          kind: "PLAN",
          valueMode: "AMOUNT",
          rows: [
            { dueKind: "AT_BOOKING", value: "100" },
            { dueKind: "DATE", dueDate: today },
          ],
        },
        base,
      ),
    ).toThrow("after today")
    expect(
      normalizePreorderPlan(
        { kind: "FULL", valueMode: "PERCENT", rows: [] },
        base,
      ).rows,
    ).toHaveLength(1)
  })
})

describe("preorder schedule state", () => {
  const plan = normalizePreorderPlan(
    {
      kind: "PLAN",
      valueMode: "PERCENT",
      rows: [
        { dueKind: "AT_BOOKING", value: "50" },
        { dueKind: "DATE", dueDate: "2027-01-10" },
      ],
    },
    { unitPriceMinor: 10_000, today },
  )
  const lines = buildPreorderSchedule({
    plan,
    unitPriceMinor: 10_000,
    quantity: 1,
    unitShippingMinor: 2_000,
    shippingMode: "LATER",
    shippingDueDate: "2027-01-20",
  })

  test("applies money in due order and marks overdue after grace days", () => {
    const state = preorderScheduleState({
      lines,
      paidMinor: 6_000,
      startedAt: new Date("2026-12-11T10:00:00Z"),
      now: new Date("2027-01-14T12:00:00Z"),
      graceDays: 3,
    })
    expect(state.lines.map((l) => [l.key, l.paidMinor, l.status])).toEqual([
      ["plan-1", 5_000, "PAID"],
      ["plan-2", 1_000, "OVERDUE"],
      ["shipping", 0, "UPCOMING"],
    ])
    expect(state.overdue).toBe(true)
    expect(state.balanceMinor).toBe(6_000)
    expect(state.nextDue).toMatchObject({ key: "plan-2", amountMinor: 4_000 })
  })

  test("within grace days a missed date is due, not overdue", () => {
    const state = preorderScheduleState({
      lines,
      paidMinor: 5_000,
      startedAt: new Date("2026-12-11T10:00:00Z"),
      now: new Date("2027-01-12T12:00:00Z"),
      graceDays: 3,
    })
    expect(state.lines[1]?.status).toBe("DUE")
    expect(state.overdue).toBe(false)
  })

  test("nothing is due before approval", () => {
    const state = preorderScheduleState({
      lines,
      paidMinor: 0,
      startedAt: null,
      now: new Date("2026-12-12T00:00:00Z"),
      graceDays: 3,
    })
    expect(state.lines[0]?.status).toBe("UPCOMING")
  })
})

describe("low places", () => {
  test("defaults to ≤5 left or ≤20% of the maximum", () => {
    const low = (maxUnits: number, placesLeft: number) =>
      preorderPlacesLow({ maxUnits, placesLeft, lowPlacesThreshold: null })
    expect(low(100, 20)).toBe(true)
    expect(low(100, 21)).toBe(false)
    expect(low(10, 5)).toBe(true)
    expect(low(10, 0)).toBe(false)
    expect(
      preorderPlacesLow({
        maxUnits: 100,
        placesLeft: 30,
        lowPlacesThreshold: 30,
      }),
    ).toBe(true)
  })
})
