import { describe, expect, it } from "bun:test"
import {
  configFrom,
  emptyPreorderForm,
  formProblems,
  koboToNaira,
  nairaToKobo,
  planInputFrom,
  planState,
  previewSchedule,
  switchValueMode,
} from "./preorder-form"

const today = "2026-12-11"
const base = () => ({
  ...emptyPreorderForm({
    unitPriceMinor: 4_500_000,
    expectedAt: "2027-02-10T00:00:00Z",
    today,
  }),
  minUnits: "40",
  maxUnits: "60",
  planKind: "PLAN" as const,
  deposit: "30",
  rows: [{ date: "2027-01-15", value: "30" }],
  balanceDate: "2027-02-05",
})

describe("preorder setup form", () => {
  it("converts naira and kobo both ways", () => {
    expect(nairaToKobo("45,000")).toBe("4500000")
    expect(nairaToKobo("12.5")).toBe("1250")
    expect(nairaToKobo("0")).toBeNull()
    expect(koboToNaira("4500050")).toBe("45000.50")
  })

  it("builds a plan with the deposit first and the balance last, ignoring empty rows", () => {
    const form = { ...base(), rows: [...base().rows, { date: "", value: "" }] }
    expect(planInputFrom(form).rows).toEqual([
      { dueKind: "AT_BOOKING", value: "30" },
      { dueKind: "DATE", dueDate: "2027-01-15", value: "30" },
      { dueKind: "DATE", dueDate: "2027-02-05" },
    ])
  })

  it("shows what is left to schedule and the server's schedule to the kobo", () => {
    const state = planState(base(), today)
    expect(state.error).toBeNull()
    expect(state.remaining).toBe(4000)
    const lines = previewSchedule(base(), today, 2, "610300")
    expect(lines?.map((l) => [l.kind, l.amountMinor])).toEqual([
      ["DEPOSIT", 2_700_000],
      ["INSTALMENT", 2_700_000],
      ["BALANCE", 3_600_000],
      ["SHIPPING", 1_220_600],
    ])
  })

  it("refuses a plan that leaves nothing for the balance", () => {
    const form = { ...base(), deposit: "70" }
    expect(
      formProblems(form, { today, lineQuantity: 60, suggested: "1" }).plan,
    ).toContain("Leave something for the balance")
  })

  it("flags min above max and max above the shipment", () => {
    const p = formProblems(
      { ...base(), minUnits: "70", maxUnits: "65" },
      { today, lineQuantity: 60, suggested: "1" },
    )
    expect(p.minUnits).toBeDefined()
    expect(p.maxUnits).toBe("More than the 60 on this shipment.")
  })

  it("keeps the plan shape when switching % to ₦ per unit", () => {
    const next = switchValueMode(base(), "AMOUNT")
    expect(next.deposit).toBe("13500")
    expect(planInputFrom(next).rows[0]).toEqual({
      dueKind: "AT_BOOKING",
      value: "1350000",
    })
  })

  it("sends suggested shipping unless overridden, and none when set later", () => {
    const fixed = configFrom(base(), { suggested: "610300", basis: "MIN" })
    expect(fixed.unitShippingMinor).toBe("610300")
    expect(fixed.commitDeadline.toISOString()).toBe(
      new Date("2027-01-20T23:59:00+01:00").toISOString(),
    )
    const later = configFrom(
      { ...base(), shippingMode: "LATER" },
      { suggested: "610300", basis: "MIN" },
    )
    expect(later.unitShippingMinor).toBeNull()
    expect(later.shippingCalculator).toBeNull()
  })
})
