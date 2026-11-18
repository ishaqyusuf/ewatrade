"use client"
import {
  type GeneralAction,
  type ReceiptSource,
  receiptDate,
  receiptSourceLine,
} from "@ewatrade/assistant/general/contracts"
import { cn } from "@ewatrade/ui"
import { GeneralChatPhotoThumb } from "./general-chat-photo"

/** The receipt a money draft was read from, with the date it applies to. */
export function draftReceipt(
  payload: GeneralAction,
): { receipt: ReceiptSource; effectiveAt?: string } | null {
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
  return null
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

/** The quiet "Receipt says …" line under a review or editor date. */
export function GeneralReceiptSays({
  receipt,
  effectiveAt,
}: {
  receipt: ReceiptSource
  effectiveAt: string | undefined
}) {
  const { receiptSays } = receiptSourceNote(receipt, effectiveAt)
  return receiptSays ? (
    <span className="text-xs text-muted-foreground">{receiptSays}</span>
  ) : null
}

/** Where a review's facts came from: "Read from the receipt." */
export function GeneralReceiptSourceLine({
  receipt,
  className,
}: {
  receipt: ReceiptSource
  className?: string
}) {
  return (
    <p className={cn("text-xs text-muted-foreground", className)}>
      {receiptSourceLine(receipt)}
    </p>
  )
}

/** An editor's receipt: the original image beside where its facts came from. */
export function GeneralReceiptSourceBlock({
  receipt,
}: {
  receipt: ReceiptSource
}) {
  return (
    <div className="grid gap-2 text-sm">
      Receipt
      <div className="flex items-center gap-3">
        <GeneralChatPhotoThumb
          attachmentId={receipt.attachmentId}
          className="size-14"
        />
        <GeneralReceiptSourceLine receipt={receipt} />
      </div>
    </div>
  )
}
