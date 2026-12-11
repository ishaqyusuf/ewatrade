import { PreorderError } from "./errors"

/**
 * Suggested unit shipping for a preorder item: the line's naira freight (the
 * shipment's freight at its pinned rate, allocated to the line) plus an
 * optional FX buffer, divided by the planned units, then a markup.
 *
 * Planned units = minimum (safest), else maximum, else a typed quantity.
 */
export type PreorderShippingBasis = "MIN" | "MAX" | "PLANNED"
export type PreorderMarkupKind = "PERCENT" | "AMOUNT"

export type PreorderShippingSuggestionInput = {
  /** Naira (book minor) freight allocated to this shipment line. */
  lineFreightMinor: bigint
  minUnits: number | null
  maxUnits: number | null
  plannedUnits: number | null
  markupKind: PreorderMarkupKind
  /** Percent with up to 2 decimals, or kobo per unit. */
  markupValue: string
  /** Percent with up to 2 decimals added to freight for currency moves. */
  fxBufferPercent: string
}

const ZERO = BigInt(0)
const HUNDRED_BP = BigInt(10_000)
const PERCENT = /^\d{1,3}(\.\d{1,2})?$/
const AMOUNT = /^\d{1,15}$/

function basisPoints(value: string, label: string) {
  const trimmed = value.trim()
  if (!PERCENT.test(trimmed))
    throw new PreorderError("INVALID", `Enter a valid ${label}.`)
  const [whole = "0", fraction = ""] = trimmed.split(".")
  return BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"))
}

function ceilDiv(a: bigint, b: bigint) {
  return (a + b - BigInt(1)) / b
}

/** Ratio as a percent string with 2 decimals, rounded half up. */
function percentOf(part: bigint, whole: bigint) {
  if (whole === ZERO) return "0.00"
  const bp =
    (part * HUNDRED_BP * BigInt(10) + whole * BigInt(5)) / (whole * BigInt(10))
  const value = bp.toString().padStart(3, "0")
  return `${value.slice(0, -2)}.${value.slice(-2)}`
}

export function preorderShippingBasis(input: {
  minUnits: number | null
  maxUnits: number | null
  plannedUnits: number | null
}): { basis: PreorderShippingBasis; units: number } | null {
  if (input.minUnits && input.minUnits > 0)
    return { basis: "MIN", units: input.minUnits }
  if (input.maxUnits && input.maxUnits > 0)
    return { basis: "MAX", units: input.maxUnits }
  if (input.plannedUnits && input.plannedUnits > 0)
    return { basis: "PLANNED", units: input.plannedUnits }
  return null
}

export function suggestPreorderUnitShipping(
  input: PreorderShippingSuggestionInput,
) {
  if (input.lineFreightMinor < ZERO)
    throw new PreorderError("INVALID", "Freight cannot be negative.")
  const basis = preorderShippingBasis(input)
  if (!basis)
    throw new PreorderError(
      "INVALID",
      "Enter a minimum, a maximum or a planned quantity to split the freight.",
    )
  const buffer = basisPoints(input.fxBufferPercent || "0", "FX buffer")
  const bufferedFreightMinor =
    (input.lineFreightMinor * (HUNDRED_BP + buffer) + HUNDRED_BP / BigInt(2)) /
    HUNDRED_BP
  const units = BigInt(basis.units)
  // Round up: a split freight never leaves kobo uncovered.
  const costPerUnitMinor = ceilDiv(bufferedFreightMinor, units)
  let markupMinor: bigint
  if (input.markupKind === "PERCENT") {
    const bp = basisPoints(input.markupValue || "0", "markup")
    markupMinor = (costPerUnitMinor * bp + HUNDRED_BP / BigInt(2)) / HUNDRED_BP
  } else {
    const value = input.markupValue.trim() || "0"
    if (!AMOUNT.test(value))
      throw new PreorderError("INVALID", "Enter a valid markup amount.")
    markupMinor = BigInt(value)
  }
  const unitShippingMinor = costPerUnitMinor + markupMinor
  return {
    basis: basis.basis,
    basisUnits: basis.units,
    freightMinor: input.lineFreightMinor.toString(),
    bufferedFreightMinor: bufferedFreightMinor.toString(),
    costPerUnitMinor: costPerUnitMinor.toString(),
    markupMinor: markupMinor.toString(),
    unitShippingMinor: unitShippingMinor.toString(),
    /** Markup as a share of cost. */
    markupPercent: percentOf(markupMinor, costPerUnitMinor),
    /** Margin as a share of the buyer's unit shipping price. */
    marginPercent: percentOf(markupMinor, unitShippingMinor),
  }
}

export type PreorderShippingSuggestion = ReturnType<
  typeof suggestPreorderUnitShipping
>
