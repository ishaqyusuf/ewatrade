import { BusinessLogoError } from "@ewatrade/db/business-logos"
import { TRPCError } from "@trpc/server"
import { BusinessLogoServiceError } from "./service"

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
    })
  throw error
}
