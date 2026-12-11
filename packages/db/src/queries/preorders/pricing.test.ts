import { describe, expect, test } from "bun:test"
import { PreorderError } from "./errors"
import { preorderShippingBasis, suggestPreorderUnitShipping } from "./pricing"

describe("preorder unit shipping suggestion", () => {
  test("divides naira freight by the minimum and shows markup and margin", () => {
    // ₦200,000 freight, minimum 50 → ₦4,000 cost; 25% markup → ₦5,000 (margin 20%).
    const result = suggestPreorderUnitShipping({
      lineFreightMinor: BigInt(20_000_000),
      minUnits: 50,
      maxUnits: 80,
      plannedUnits: null,
      markupKind: "PERCENT",
      markupValue: "25",
      fxBufferPercent: "0",
    })
    expect(result).toMatchObject({
      basis: "MIN",
      basisUnits: 50,
      costPerUnitMinor: "400000",
      markupMinor: "100000",
      unitShippingMinor: "500000",
      markupPercent: "25.00",
      marginPercent: "20.00",
    })
  })

  test("falls back to maximum, then planned quantity", () => {
    expect(
      preorderShippingBasis({ minUnits: null, maxUnits: 40, plannedUnits: 9 }),
    ).toEqual({ basis: "MAX", units: 40 })
    expect(
      preorderShippingBasis({
        minUnits: null,
        maxUnits: null,
        plannedUnits: 9,
      }),
    ).toEqual({ basis: "PLANNED", units: 9 })
    expect(() =>
      suggestPreorderUnitShipping({
        lineFreightMinor: BigInt(100),
        minUnits: null,
        maxUnits: null,
        plannedUnits: null,
        markupKind: "AMOUNT",
        markupValue: "0",
        fxBufferPercent: "0",
      }),
    ).toThrow(PreorderError)
  })

  test("applies the FX buffer and rounds the unit cost up to cover every kobo", () => {
    const result = suggestPreorderUnitShipping({
      lineFreightMinor: BigInt(1_000_000),
      minUnits: 3,
      maxUnits: null,
      plannedUnits: null,
      markupKind: "AMOUNT",
      markupValue: "50000",
      fxBufferPercent: "5",
    })
    // 1,000,000 × 1.05 = 1,050,000 ÷ 3 = 350,000 exactly; + ₦500 markup.
    expect(result.bufferedFreightMinor).toBe("1050000")
    expect(result.costPerUnitMinor).toBe("350000")
    expect(result.unitShippingMinor).toBe("400000")
    const odd = suggestPreorderUnitShipping({
      lineFreightMinor: BigInt(1000),
      minUnits: 3,
      maxUnits: null,
      plannedUnits: null,
      markupKind: "PERCENT",
      markupValue: "0",
      fxBufferPercent: "0",
    })
    expect(odd.costPerUnitMinor).toBe("334")
    expect(BigInt(odd.costPerUnitMinor) * BigInt(3)).toBeGreaterThanOrEqual(
      BigInt(1000),
    )
  })
})
