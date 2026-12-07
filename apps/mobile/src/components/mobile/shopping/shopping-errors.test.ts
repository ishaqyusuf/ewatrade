import { describe, expect, test } from "bun:test"
import { shoppingErrorCode, shoppingScanProblem } from "./shopping-errors"

const refusal = (shoppingErrorCode: string, message = "Server text") => ({
  message,
  data: { shoppingErrorCode },
})

describe("shopping scan problems", () => {
  test("reads the stable refusal code", () => {
    expect(shoppingErrorCode(refusal("CODE_REVOKED"))).toBe("CODE_REVOKED")
    expect(shoppingErrorCode(new Error("x"))).toBeNull()
    expect(shoppingErrorCode(null)).toBeNull()
  })

  test("a link that is not an EwaTrade code goes back to the camera", () => {
    expect(shoppingScanProblem({ kind: "not-ewatrade" })).toMatchObject({
      kind: "invalid",
      action: "scan",
    })
  })

  test("maps each refusal to its scanner state", () => {
    const kind = (code: string) =>
      shoppingScanProblem({ kind: "error", error: refusal(code) }).kind
    expect(kind("CODE_UNKNOWN")).toBe("invalid")
    expect(kind("CODE_REVOKED")).toBe("revoked")
    expect(kind("CODE_EXPIRED")).toBe("revoked")
    expect(kind("CODE_USED_UP")).toBe("revoked")
    expect(kind("SHOPPING_NOT_ENABLED")).toBe("disabled")
    expect(kind("TOO_MANY_REQUESTS")).toBe("busy")
    expect(kind("SOMETHING_NEW")).toBe("other")
  })

  test("a revoked code says what to do, not the title again", () => {
    expect(
      shoppingScanProblem({
        kind: "error",
        error: refusal("CODE_REVOKED", "This code was switched off."),
      }).body,
    ).toBe("Ask the business for their new code.")
  })

  test("an expired code keeps the server's plain message", () => {
    expect(
      shoppingScanProblem({
        kind: "error",
        error: refusal("CODE_EXPIRED", "This code has expired."),
      }).body,
    ).toBe("This code has expired.")
  })

  test("a transport failure is the offline state and retries", () => {
    expect(
      shoppingScanProblem({
        kind: "error",
        error: new TypeError("Network request failed"),
      }),
    ).toMatchObject({ kind: "offline", action: "retry" })
  })
})
