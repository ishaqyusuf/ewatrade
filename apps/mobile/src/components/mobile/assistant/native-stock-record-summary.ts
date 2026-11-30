import type { StatusPillTone } from "../green-till/kit"

export const NOT_RECORDED = "Not recorded"

/** "30 Nov 2026, 11:05" in the phone's time zone, or "Not recorded". */
export function readableWhen(value: Date | string | null | undefined) {
  if (!value) return NOT_RECORDED
  const at = new Date(value)
  if (!Number.isFinite(at.getTime())) return NOT_RECORDED
  const day = at.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
  const time = at.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
  return `${day}, ${time}`
}

/** "IN_TRANSIT" → "In transit". */
export function sentenceWords(value: string) {
  const words = value.toLowerCase().replaceAll("_", " ")
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function recordStatusPill(status: string): {
  label: string
  tone: StatusPillTone
} {
  switch (status) {
    case "FINALIZED":
    case "COMPLETED":
    case "RECEIVED":
      return { label: sentenceWords(status), tone: "ok" }
    case "DRAFT":
      return { label: "Draft", tone: "warn" }
    case "IN_TRANSIT":
      return { label: "In transit", tone: "info" }
    case "CANCELLED":
      return { label: "Cancelled", tone: "muted" }
    default:
      return { label: sentenceWords(status), tone: "muted" }
  }
}

const toNumber = (value: string | number) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

/** "+40" / "−2" / "0" for a quantity change; keeps the given decimals. */
export function signedQuantity(delta: string | number) {
  const value = toNumber(delta)
  const text = String(delta).replace(/^[-+]/, "")
  if (value > 0) return `+${text}`
  if (value < 0) return `−${text}`
  return "0"
}

export function onHandChange(previous: string, resulting: string) {
  const delta = toNumber(resulting) - toNumber(previous)
  return {
    direction: delta > 0 ? "up" : delta < 0 ? "down" : "none",
    text: `${previous} → ${resulting} on hand`,
  } as const
}

/** Headline for a count or closeout: "2 of 3 differ" or "All 3 match". */
export function varianceHeadline(variances: Array<string | number>) {
  const total = variances.length
  const differ = variances.filter((value) => toNumber(value) !== 0).length
  if (!total) return "No items"
  if (!differ) return total === 1 ? "It matches" : `All ${total} match`
  return `${differ} of ${total} differ`
}

/** Headline for a stock operation: the one change, or the item count. */
export function operationHeadline(
  movements: Array<{
    enteredQuantity: string
    enteredInventoryUnitName: string
    previousOnHandQuantity: string
    resultingOnHandQuantity: string
  }>,
) {
  if (movements.length === 1) {
    const [row] = movements
    if (!row) return "No items"
    const delta =
      toNumber(row.resultingOnHandQuantity) -
      toNumber(row.previousOnHandQuantity)
    const sign = delta > 0 ? "+" : delta < 0 ? "−" : ""
    return `${sign}${row.enteredQuantity.replace(/^[-+]/, "")} ${row.enteredInventoryUnitName}`
  }
  return `${movements.length} items`
}
