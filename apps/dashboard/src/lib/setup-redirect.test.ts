import { describe, expect, test } from "bun:test"
import { setupRedirectPath } from "./setup-redirect"

describe("setup redirect", () => {
  test("keeps a domain picked on the website", () => {
    expect(setupRedirectPath("?domain=mamaput.com.ng&intent=tok_1&x=1")).toBe(
      "/setup?domain=mamaput.com.ng&intent=tok_1",
    )
  })

  test("plain /setup otherwise", () => {
    expect(setupRedirectPath("")).toBe("/setup")
    expect(setupRedirectPath(null)).toBe("/setup")
    expect(setupRedirectPath("?domain=mamaput.com.ng")).toBe("/setup")
  })
})
