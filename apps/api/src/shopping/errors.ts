import { ShoppingError, type ShoppingErrorCode } from "@ewatrade/db/shopping"
import { ruleRejectedError } from "@ewatrade/errors"
import { TRPCError } from "@trpc/server"
import { getHTTPStatusCodeFromError } from "@trpc/server/http"

type TRPCCode = ConstructorParameters<typeof TRPCError>[0]["code"]

const trpcCodes: Record<ShoppingErrorCode, TRPCCode> = {
  SHOPPING_NOT_ENABLED: "PRECONDITION_FAILED",
  SHOPPING_FORBIDDEN: "FORBIDDEN",
  SHOPPING_OWNER_ONLY: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  INVALID_INPUT: "BAD_REQUEST",
  CODE_UNKNOWN: "NOT_FOUND",
  CODE_REVOKED: "FORBIDDEN",
  CODE_INACTIVE: "FORBIDDEN",
  CODE_EXPIRED: "FORBIDDEN",
  CODE_USED_UP: "FORBIDDEN",
  CODE_WRONG_KIND: "BAD_REQUEST",
  MEMBERSHIP_SUSPENDED: "FORBIDDEN",
  AGE_REQUIRED: "PRECONDITION_FAILED",
  NOT_A_GUEST: "BAD_REQUEST",
  ACCOUNT_EXISTS: "CONFLICT",
  VERIFICATION_FAILED: "BAD_REQUEST",
  TOO_MANY_REQUESTS: "TOO_MANY_REQUESTS",
  TRIP_NOT_OPEN: "CONFLICT",
  TRIP_NOT_AWAITING_RECEIPT: "CONFLICT",
  TRIP_NOT_RECONCILED: "CONFLICT",
  TRIP_CLOSED: "CONFLICT",
  PHOTO_NOT_READY: "CONFLICT",
  SHOP_NOT_AVAILABLE: "PRECONDITION_FAILED",
  STOREFRONT_NOT_LIVE: "PRECONDITION_FAILED",
  HANDOFF_NOT_FOUND: "NOT_FOUND",
  ITEM_NOT_FOUND: "NOT_FOUND",
  ORDER_NOT_OPEN: "CONFLICT",
  ORDER_EMPTY: "BAD_REQUEST",
}

/**
 * Shopping messages are plain shopper/owner text with no private data, so they
 * reach the app as the public message. The stable code rides along as
 * `data.shoppingErrorCode` (see the tRPC error formatter).
 */
export function shoppingTRPCError(error: unknown): never {
  if (error instanceof ShoppingError)
    throw new TRPCError({
      code: trpcCodes[error.code],
      message: error.message,
      cause: ruleRejectedError(error, `shopping.${error.code}`),
    })
  throw error
}

/** HTTP status for a shopping refusal on the plain (non-tRPC) photo routes. */
export function shoppingHttpStatus(error: ShoppingError) {
  return getHTTPStatusCodeFromError(
    new TRPCError({ code: trpcCodes[error.code], message: error.message }),
  )
}

export async function mapShopping<T>(operation: () => Promise<T>) {
  try {
    return await operation()
  } catch (error) {
    shoppingTRPCError(error)
  }
}

/** Walks a cause chain (TRPCError → AppError → ShoppingError) for the stable code. */
export function findShoppingErrorCode(error: unknown) {
  let current: unknown = error
  for (let depth = 0; depth < 4 && current; depth++) {
    if (current instanceof ShoppingError) return current.code
    current =
      typeof current === "object" && current !== null
        ? Reflect.get(current, "cause")
        : undefined
  }
  return undefined
}
