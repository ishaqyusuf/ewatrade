import { beforeEach, expect, test } from "bun:test"
import {
  clearSessionUserHints,
  readSessionUserHint,
  rememberSessionUser,
  sessionCookieToken,
} from "./session-user-hint"

beforeEach(() => clearSessionUserHints())

test("hints only tokens that validated, never QA-derived ones", () => {
  expect(readSessionUserHint("token-a")).toBeUndefined()
  rememberSessionUser(["token-a", null, "qas_scoped"], "user-a")
  expect(readSessionUserHint("token-a")).toBe("user-a")
  expect(readSessionUserHint("qas_scoped")).toBeUndefined()
  expect(readSessionUserHint(null)).toBeUndefined()
})

test("stays bounded, dropping the least recently used hint", () => {
  rememberSessionUser(["first"], "user-1")
  for (let index = 0; index < 4_999; index++)
    rememberSessionUser([`token-${index}`], "user")
  // Touching the oldest keeps it; the next oldest falls out instead.
  expect(readSessionUserHint("first")).toBe("user-1")
  rememberSessionUser(["overflow"], "user")
  expect(readSessionUserHint("first")).toBe("user-1")
  expect(readSessionUserHint("token-0")).toBeUndefined()
})

test("reads the unsigned token from a signed session cookie", () => {
  expect(
    sessionCookieToken(
      new Map([
        ["ewatrade.active_tenant_slug", "shop"],
        ["better-auth.session_token", "abc.def%2Bsig%3D"],
      ]),
    ),
  ).toBe("abc")
  expect(
    sessionCookieToken(
      new Map([["__Secure-better-auth.session_token", "x.y"]]),
    ),
  ).toBe("x")
  expect(sessionCookieToken(new Map([["other", "a.b"]]))).toBeNull()
})
