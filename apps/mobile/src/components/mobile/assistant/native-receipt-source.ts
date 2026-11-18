import {
  type GeneralAction,
  type ReceiptSource,
  receiptDate,
  receiptSourceLine,
} from "@ewatrade/assistant/general/contracts"

/** The bank receipt a money draft was read from, with the date it applies to. */
export function draftReceipt(
  payload: GeneralAction,
): { receipt: ReceiptSource; effectiveAt?: string } | undefined {
  if (
    (payload.action === "money_payment_out" ||
      payload.action === "money_transfer_simple") &&
    payload.receipt
  )
    return { receipt: payload.receipt, effectiveAt: payload.effectiveAt }
  if (payload.action === "money_account_create" && payload.thenMove?.receipt)
    return {
      receipt: payload.thenMove.receipt,
      effectiveAt: payload.thenMove.effectiveAt,
    }
  return undefined
}

const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

/**
 * "Read from the receipt[ and your caption]." and, when the caption moved
 * the day, "Receipt says Today, 8:42 am" (Workshop MA15–MA18).
 */
export function receiptSourceNote(
  receipt: ReceiptSource,
  effectiveAt: string | undefined,
  timeZone = localZone(),
  now?: Date,
) {
  return {
    source: receiptSourceLine(receipt),
    receiptSays: effectiveAt
      ? receiptDate(receipt, effectiveAt, timeZone || "UTC", now).receipt
      : undefined,
  }
}
