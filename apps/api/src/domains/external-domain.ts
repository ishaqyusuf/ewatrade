import { normalizeConnectableDomain } from "@ewatrade/domains"
import { ruleRejectedError } from "@ewatrade/errors"
import { TRPCError } from "@trpc/server"

/**
 * Parses the address an owner types into "Connect your own". The rule's own
 * words ("Only .com.ng, .com and .ng domains…") reach the owner; a schema error
 * would show only "Review the information provided".
 */
export function parseExternalDomain(value: string) {
  try {
    return normalizeConnectableDomain(value)
  } catch (error) {
    const cause =
      error instanceof Error ? error : new Error("Enter a valid domain.")
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: cause.message,
      cause: ruleRejectedError(cause, "domains.connectExternal"),
    })
  }
}
