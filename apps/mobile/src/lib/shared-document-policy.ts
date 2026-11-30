import { EXPENSE_RECEIPT_MAX_BYTES } from "@ewatrade/utils/expense-receipt-state"
import type { SharedDocument } from "./shared-document"

export function sharedCatalogAvailability(
  contentType: SharedDocument["contentType"],
  canEdit: boolean,
) {
  if (contentType === "application/pdf") return "Available for images only"
  return canEdit ? null : "Catalog editing access required"
}

export function sharedTransactionAvailability(
  size: number,
  canManage: boolean,
) {
  if (!canManage) return "Owner or admin access required"
  return size > EXPENSE_RECEIPT_MAX_BYTES ? "Choose a file up to 10 MB" : null
}

/** Decimal units, like the Files and Photos apps, so a file over the
 * 10,000,000-byte Expense limit never reads as "9.7 MB". */
export function formatSharedDocumentSize(bytes: number) {
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1000))} KB`
  return `${(Math.ceil(bytes / 100_000) / 10).toFixed(1)} MB`
}
