import { describe, expect, test } from "bun:test"
import { CatalogError } from "@ewatrade/db/queries"
import { toPublicError } from "@ewatrade/errors"
import { STALE_SERVICE_JOB_MESSAGE, serviceError } from "./services"

describe("service job refusals", () => {
  test("a stale job view says the job changed, not stock", () => {
    const failure = serviceError(
      new CatalogError(
        "REVISION_CONFLICT",
        "Service allocation linkage changed. Reload before retrying.",
      ),
    )
    expect(failure.code).toBe("CONFLICT")
    const publicError = toPublicError(failure)
    expect(publicError.message).toBe(STALE_SERVICE_JOB_MESSAGE)
    expect(publicError.message).not.toContain("Stock")
    expect(publicError.message).not.toContain("allocation")
  })

  test("other conflicts keep their existing mapping", () => {
    const failure = serviceError(
      new CatalogError("IDEMPOTENCY_MISMATCH", "private detail"),
    )
    expect(failure.code).toBe("CONFLICT")
    expect(toPublicError(failure).message).not.toContain("private")
  })
})
