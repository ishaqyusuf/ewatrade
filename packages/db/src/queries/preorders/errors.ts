export type PreorderErrorCode =
  | "INVALID"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "CONFLICT"
  | "STALE"
  | "UNAVAILABLE"
  | "FULLY_BOOKED"
  | "DEADLINE_PASSED"
  | "PRICE_CHANGED"
  | "REPLAY_MISMATCH"
  | "RATE_LIMITED"
  | "DUPLICATE_TRANSFER"

/** Rule refusals the person can act on; messages are safe to show. */
export class PreorderError extends Error {
  readonly code: PreorderErrorCode
  readonly field?: string
  constructor(code: PreorderErrorCode, message: string, field?: string) {
    super(message)
    this.name = "PreorderError"
    this.code = code
    this.field = field
  }
}
