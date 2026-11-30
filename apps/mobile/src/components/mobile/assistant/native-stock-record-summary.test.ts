import { describe, expect, it } from "bun:test"
import {
  NOT_RECORDED,
  onHandChange,
  operationHeadline,
  readableWhen,
  recordStatusPill,
  signedQuantity,
  varianceHeadline,
} from "./native-stock-record-summary"

describe("native stock record summary", () => {
  it("never shows an ISO timestamp", () => {
    const text = readableWhen("2026-11-30T11:05:00.000Z")
    expect(text).toContain("2026")
    expect(text).not.toContain("T11")
    expect(text).not.toContain("Z")
    expect(readableWhen(null)).toBe(NOT_RECORDED)
    expect(readableWhen("not a date")).toBe(NOT_RECORDED)
  })

  it("reads statuses as words with a tone", () => {
    expect(recordStatusPill("FINALIZED")).toEqual({
      label: "Finalized",
      tone: "ok",
    })
    expect(recordStatusPill("IN_TRANSIT")).toEqual({
      label: "In transit",
      tone: "info",
    })
    expect(recordStatusPill("DRAFT").tone).toBe("warn")
    expect(recordStatusPill("SOMETHING_NEW").label).toBe("Something new")
  })

  it("signs quantity changes", () => {
    expect(signedQuantity("40")).toBe("+40")
    expect(signedQuantity("-2.5")).toBe("−2.5")
    expect(signedQuantity("0")).toBe("0")
    expect(onHandChange("12", "52")).toEqual({
      direction: "up",
      text: "12 → 52 on hand",
    })
    expect(onHandChange("5", "3").direction).toBe("down")
  })

  it("summarises counts and operations", () => {
    expect(varianceHeadline(["-2", "-1", "0"])).toBe("2 of 3 differ")
    expect(varianceHeadline(["0", "0"])).toBe("All 2 match")
    expect(varianceHeadline([])).toBe("No items")
    const row = {
      enteredQuantity: "40",
      enteredInventoryUnitName: "crates",
      previousOnHandQuantity: "12",
      resultingOnHandQuantity: "52",
    }
    expect(operationHeadline([row])).toBe("+40 crates")
    expect(
      operationHeadline([
        { ...row, previousOnHandQuantity: "52", resultingOnHandQuantity: "12" },
      ]),
    ).toBe("−40 crates")
    expect(operationHeadline([row, row])).toBe("2 items")
  })
})
