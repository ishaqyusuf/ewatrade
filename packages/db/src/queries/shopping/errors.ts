/** Stable Shopping error codes; the API maps each to a tRPC code and keeps the code in `appError`. */
export type ShoppingErrorCode =
  | "SHOPPING_NOT_ENABLED"
  | "SHOPPING_FORBIDDEN"
  | "SHOPPING_OWNER_ONLY"
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "CODE_UNKNOWN"
  | "CODE_REVOKED"
  | "CODE_INACTIVE"
  | "CODE_EXPIRED"
  | "CODE_USED_UP"
  | "CODE_WRONG_KIND"
  | "MEMBERSHIP_SUSPENDED"
  | "AGE_REQUIRED"
  | "NOT_A_GUEST"
  | "ACCOUNT_EXISTS"
  | "VERIFICATION_FAILED"
  | "TOO_MANY_REQUESTS"
  | "TRIP_NOT_OPEN"
  | "TRIP_NOT_AWAITING_RECEIPT"
  | "TRIP_NOT_RECONCILED"
  | "TRIP_CLOSED"
  | "PHOTO_NOT_READY"
  | "SHOP_NOT_AVAILABLE"
  | "STOREFRONT_NOT_LIVE"
  | "HANDOFF_NOT_FOUND"
  | "ITEM_NOT_FOUND"
  | "ORDER_NOT_OPEN"
  | "ORDER_EMPTY"

export class ShoppingError extends Error {
  constructor(
    readonly code: ShoppingErrorCode,
    message: string,
  ) {
    super(message)
    this.name = "ShoppingError"
  }
}

export function isShoppingError(error: unknown): error is ShoppingError {
  return error instanceof ShoppingError
}
