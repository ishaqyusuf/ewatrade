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
