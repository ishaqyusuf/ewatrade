import { expect, test } from "bun:test"
import { BusinessLogoError } from "@ewatrade/db/business-logos"
import { toPublicError } from "@ewatrade/errors"
import { businessLogoTRPCError } from "./errors"
import { BusinessLogoServiceError } from "./service"

function thrown(error: unknown) {
  try {
    businessLogoTRPCError(error)
  } catch (caught) {
    return caught
  }
  throw new Error("expected a throw")
}

test("owners see the logo message, not a generic one", () => {
  const limit = thrown(
    new BusinessLogoError(
      "LIMIT",
      "You have used this month's logo ideas. More are available next month.",
    ),
  )
  expect(limit).toMatchObject({ code: "TOO_MANY_REQUESTS" })
  expect(toPublicError(limit).message).toBe(
    "You have used this month's logo ideas. More are available next month.",
  )
  const noIdeas = thrown(
    new BusinessLogoServiceError(
      "NO_IDEAS",
      "We couldn't draw ideas this time. Nothing was used. Try again.",
    ),
  )
  expect(noIdeas).toMatchObject({ code: "SERVICE_UNAVAILABLE" })
  expect(toPublicError(noIdeas)).toMatchObject({
    code: "RULE_REJECTED",
    message: "We couldn't draw ideas this time. Nothing was used. Try again.",
  })
})

test("not found keeps the fixed public text", () => {
  const missing = thrown(new BusinessLogoError("NOT_FOUND", "Logo not found."))
  expect(missing).toMatchObject({ code: "NOT_FOUND" })
  expect(toPublicError(missing).code).toBe("NOT_FOUND")
})
