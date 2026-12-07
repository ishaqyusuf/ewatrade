import { shoppingCodeTokenFromUrl } from "@/lib/shopping-code-link"
import { startupAccessFailureState } from "@/lib/startup-splash-state"

/** A 43-character token on its own, or any shopping code link. */
export function shoppingTokenFromText(text: string) {
  const value = text.trim()
  if (/^[A-Za-z0-9_-]{43}$/.test(value)) return value
  return shoppingCodeTokenFromUrl(value)
}

/** Stable refusal code the Shopping API puts on `error.data.shoppingErrorCode`. */
export function shoppingErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") return null
  const data = (error as { data?: { shoppingErrorCode?: unknown } }).data
  return typeof data?.shoppingErrorCode === "string"
    ? data.shoppingErrorCode
    : null
}

export function isShoppingOffline(error: unknown) {
  const message =
    error && typeof error === "object" && "message" in error
      ? String((error as { message: unknown }).message)
      : ""
  return startupAccessFailureState({ message }) === "offline"
}

export type ShoppingScanProblemKind =
  | "invalid"
  | "revoked"
  | "disabled"
  | "offline"
  | "busy"
  | "other"

export type ShoppingScanProblem = {
  kind: ShoppingScanProblemKind
  title: string
  body: string
  /** "retry" re-checks the same code; "scan" goes back to the camera. */
  action: "retry" | "scan"
}

/**
 * What the scanner says about a code it can't use. `businessName` is only
 * known for codes the server recognised.
 */
export function shoppingScanProblem(
  input:
    | { kind: "not-ewatrade" }
    | { kind: "not-joinable"; businessName: string }
    | { kind: "error"; error: unknown },
): ShoppingScanProblem {
  if (input.kind === "not-ewatrade")
    return {
      kind: "invalid",
      title: "This isn’t an ẸwáTrade code",
      body: "Scan the code a business gave you, or the ẸwáTrade code on a shop’s banner.",
      action: "scan",
    }
  if (input.kind === "not-joinable")
    return {
      kind: "invalid",
      title: `${input.businessName} isn’t taking shoppers yet`,
      body: "This code can’t be used to join yet. Ask the business for their shopping access code.",
      action: "scan",
    }
  const { error } = input
  if (isShoppingOffline(error))
    return {
      kind: "offline",
      title: "No connection",
      body: "Joining needs the internet. Connect to Wi‑Fi or data, then try again.",
      action: "retry",
    }
  const message =
    error && typeof error === "object" && "message" in error
      ? String((error as { message: unknown }).message)
      : ""
  switch (shoppingErrorCode(error)) {
    case "CODE_UNKNOWN":
    case "CODE_WRONG_KIND":
      return {
        kind: "invalid",
        title: "This isn’t an ẸwáTrade code",
        body: "Scan the code a business gave you, or the ẸwáTrade code on a shop’s banner.",
        action: "scan",
      }
    case "CODE_REVOKED":
      // The server's message repeats the title; say what to do instead.
      return {
        kind: "revoked",
        title: "This code was switched off",
        body: "Ask the business for their new code.",
        action: "scan",
      }
    case "CODE_EXPIRED":
    case "CODE_USED_UP":
    case "CODE_INACTIVE":
      return {
        kind: "revoked",
        title: "This code was switched off",
        body: message || "Ask the business for their new code.",
        action: "scan",
      }
    case "SHOPPING_NOT_ENABLED":
      return {
        kind: "disabled",
        title: "This business hasn’t turned on shopping",
        body: "Ask them to switch on Shopping in ẸwáTrade, then scan again.",
        action: "scan",
      }
    case "TOO_MANY_REQUESTS":
      return {
        kind: "busy",
        title: "Too many tries",
        body: message || "Wait a few minutes, then try again.",
        action: "retry",
      }
    default:
      return {
        kind: "other",
        title: "We couldn’t check this code",
        body: message || "Try again in a moment.",
        action: "retry",
      }
  }
}
