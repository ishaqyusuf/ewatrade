import { getCurrencySymbol, majorToMinor } from "@ewatrade/utils"

/**
 * Receipt entry maths for a shopping trip (Phase 4). Amounts are integer minor
 * units. A line total is split into a unit price the same way the server does
 * (`Math.round(total / quantity)`), so the cart total and difference shown
 * here match what reconcile stores; any rounding remainder stays inside the
 * difference.
 */

export type ReceiptCartLine = {
  id: string
  quantity: number
  unitPriceMinor: number | null
}

export type ReceiptPriceMode = "each" | "line"

/** What the shopper typed for one line; untouched lines have no entry. */
export type ReceiptLineEntry = {
  mode: ReceiptPriceMode
  /** Typed amount in major units ("1,200.50"); empty = not entered. */
  amount: string
  /** The till's count when it differs from the cart. */
  quantity?: number
}

export type ReceiptDraft = Record<string, ReceiptLineEntry | undefined>

export type EffectiveReceiptLine = {
  quantity: number
  unitPriceMinor: number | null
  lineTotalMinor: number | null
  changed: boolean
}

/** Unit price from a receipt line total, rounded like the server. */
export function unitPriceFromLineTotal(
  lineTotalMinor: number,
  quantity: number,
) {
  if (!Number.isSafeInteger(lineTotalMinor) || lineTotalMinor < 0)
    throw new Error("Line total must be a whole, non-negative amount.")
  if (!Number.isSafeInteger(quantity) || quantity < 1)
    throw new Error("Quantity must be at least 1.")
  return Math.round(lineTotalMinor / quantity)
}

/** Typed major-unit amount → minor units; null when empty or invalid. */
export function receiptAmountMinor(amount: string) {
  const minor = majorToMinor(amount)
  return minor === null || minor < 0 ? null : minor
}

export function effectiveReceiptLine(
  line: ReceiptCartLine,
  entry: ReceiptLineEntry | undefined,
): EffectiveReceiptLine {
  const quantity =
    entry?.quantity !== undefined && entry.quantity >= 1
      ? Math.trunc(entry.quantity)
      : line.quantity
  const typed = entry ? receiptAmountMinor(entry.amount) : null
  const unitPriceMinor =
    typed === null
      ? line.unitPriceMinor
      : entry?.mode === "line"
        ? unitPriceFromLineTotal(typed, quantity)
        : typed
  return {
    quantity,
    unitPriceMinor,
    lineTotalMinor: unitPriceMinor === null ? null : unitPriceMinor * quantity,
    changed:
      quantity !== line.quantity || unitPriceMinor !== line.unitPriceMinor,
  }
}

/** Missing-price lines first, each group in cart order. */
export function orderReceiptLines<T extends ReceiptCartLine>(lines: T[]) {
  return [
    ...lines.filter((line) => line.unitPriceMinor === null),
    ...lines.filter((line) => line.unitPriceMinor !== null),
  ]
}

export type ReceiptSummary = {
  itemCount: number
  pricedTotalMinor: number
  /** Lines still without a price after what was typed. */
  missingCount: number
  /** Receipt − cart; null until every line has a price and a total is typed. */
  differenceMinor: number | null
}

export function summarizeReceipt(
  lines: readonly ReceiptCartLine[],
  draft: ReceiptDraft,
  receiptTotalMinor: number | null,
): ReceiptSummary {
  let itemCount = 0
  let pricedTotalMinor = 0
  let missingCount = 0
  for (const line of lines) {
    const effective = effectiveReceiptLine(line, draft[line.id])
    itemCount += effective.quantity
    if (effective.lineTotalMinor === null) missingCount += 1
    else pricedTotalMinor += effective.lineTotalMinor
  }
  return {
    itemCount,
    pricedTotalMinor,
    missingCount,
    differenceMinor:
      receiptTotalMinor === null || missingCount > 0
        ? null
        : receiptTotalMinor - pricedTotalMinor,
  }
}

export type ReconcileLineInput = {
  lineId: string
  quantity?: number
  unitPriceMinor?: number
  lineTotalMinor?: number
}

/**
 * Only lines the shopper changed. A typed line total goes to the server as
 * `lineTotalMinor` (it splits with the same rounding); a typed unit price as
 * `unitPriceMinor`.
 */
export function buildReconcileLines(
  lines: readonly ReceiptCartLine[],
  draft: ReceiptDraft,
): ReconcileLineInput[] {
  const out: ReconcileLineInput[] = []
  for (const line of lines) {
    const entry = draft[line.id]
    if (!entry) continue
    const effective = effectiveReceiptLine(line, entry)
    if (!effective.changed) continue
    const typed = receiptAmountMinor(entry.amount)
    out.push({
      lineId: line.id,
      ...(effective.quantity !== line.quantity
        ? { quantity: effective.quantity }
        : {}),
      ...(typed === null
        ? {}
        : entry.mode === "line"
          ? { lineTotalMinor: typed }
          : { unitPriceMinor: typed }),
    })
  }
  return out
}

/** "₦1,200" for whole amounts, "₦1,200.50" otherwise. */
export function formatShoppingMoney(minor: number, currencyCode: string) {
  const symbol = getCurrencySymbol(currencyCode)
  const absolute = Math.abs(minor)
  const whole = absolute % 100 === 0
  const amount = new Intl.NumberFormat("en-US", {
    maximumFractionDigits: whole ? 0 : 2,
    minimumFractionDigits: whole ? 0 : 2,
  }).format(absolute / 100)
  return `${minor < 0 ? "−" : ""}${symbol}${amount}`
}

/** "Matches the receipt" or "Receipt is ₦1,450 more|less". */
export function describeReceiptDifference(
  differenceMinor: number,
  currencyCode: string,
) {
  if (differenceMinor === 0) return "Matches the receipt"
  return `Receipt is ${formatShoppingMoney(Math.abs(differenceMinor), currencyCode)} ${differenceMinor > 0 ? "more" : "less"}`
}

/** The receipt screen's one action, from what is still missing. */
export function receiptSaveAction(
  summary: ReceiptSummary,
  receiptTotalMinor: number | null,
  currencyCode: string,
): { label: string; enabled: boolean } {
  if (summary.missingCount > 0)
    return {
      label: `Enter ${summary.missingCount} missing price${summary.missingCount > 1 ? "s" : ""}`,
      enabled: false,
    }
  if (receiptTotalMinor === null)
    return { label: "Enter the receipt total", enabled: false }
  const difference = summary.differenceMinor ?? 0
  return difference === 0
    ? { label: "Save trip", enabled: true }
    : {
        label: `Save with ${formatShoppingMoney(Math.abs(difference), currencyCode)} difference`,
        enabled: true,
      }
}
