import { BusinessLogoError } from "@ewatrade/db/business-logos"
import { ruleRejectedError } from "@ewatrade/errors"
import { TRPCError } from "@trpc/server"
import { BusinessLogoServiceError } from "./service"

/**
 * Logo errors carry plain owner-facing text ("You have used this month's logo
 * ideas…") with no private data, so it reaches the page as the public message;
 * the tRPC code keeps the HTTP status.
 */
export function businessLogoTRPCError(error: unknown): never {
  if (error instanceof BusinessLogoError)
    throw new TRPCError({
      code:
        error.code === "NOT_FOUND"
          ? "NOT_FOUND"
          : error.code === "LIMIT"
            ? "TOO_MANY_REQUESTS"
            : "CONFLICT",
      message: error.message,
      ...(error.code === "NOT_FOUND"
        ? {}
        : { cause: ruleRejectedError(error, "businessLogo") }),
    })
  if (error instanceof BusinessLogoServiceError)
    throw new TRPCError({
      code:
        error.code === "NOT_FOUND"
          ? "NOT_FOUND"
          : error.code === "REJECTED"
            ? "UNPROCESSABLE_CONTENT"
            : error.code === "AI_UNAVAILABLE"
              ? "PRECONDITION_FAILED"
              : "SERVICE_UNAVAILABLE",
      message: error.message,
      ...(error.code === "NOT_FOUND"
        ? {}
        : { cause: ruleRejectedError(error, "businessLogo") }),
    })
  throw error
}
