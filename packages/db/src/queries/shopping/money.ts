/** Pure cart maths shared by the trip repository and its tests. Amounts are minor units. */

export type ShoppingLineAmounts = {
  quantity: number
  unitPriceMinor: number | null
  removedAt?: Date | null
}

export type ShoppingCartSummary = {
  /** Active lines. */
  lineCount: number
  /** Sum of quantities on active lines. */
  itemCount: number
  /** Sum of quantity × unit price over priced active lines. */
  pricedTotalMinor: number
  /** Active lines still without a price ("+ N items without price"). */
  missingPriceLineCount: number
}

export function summarizeShoppingLines(
  lines: readonly ShoppingLineAmounts[],
): ShoppingCartSummary {
  let lineCount = 0
  let itemCount = 0
  let pricedTotalMinor = 0
  let missingPriceLineCount = 0
  for (const line of lines) {
    if (line.removedAt) continue
    lineCount += 1
    itemCount += line.quantity
    if (line.unitPriceMinor === null) missingPriceLineCount += 1
    else pricedTotalMinor += line.quantity * line.unitPriceMinor
  }
  return { lineCount, itemCount, pricedTotalMinor, missingPriceLineCount }
}

/** Receipt total minus cart total: positive means the till charged more. */
export function shoppingReceiptDifference(
  cartTotalMinor: number,
  receiptTotalMinor: number,
) {
  return receiptTotalMinor - cartTotalMinor
}

/** Unit price from a receipt line total; rounding stays inside the stored difference. */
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

const DAY_MS = 24 * 60 * 60_000
/** Prices older than this show "may have changed". */
export const SHOPPING_PRICE_STALE_DAYS = 60

export function describeShoppingPriceAge(observedAt: Date, now = new Date()) {
  const ageDays = Math.max(
    0,
    Math.floor((now.getTime() - observedAt.getTime()) / DAY_MS),
  )
  return { ageDays, stale: ageDays > SHOPPING_PRICE_STALE_DAYS }
}
