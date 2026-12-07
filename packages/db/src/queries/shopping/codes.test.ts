import { expect, test } from "bun:test"
import {
  buildShoppingCodeUrl,
  deriveShoppingCodeToken,
  hashShoppingCodeToken,
  isShoppingCodeToken,
} from "./codes"

const env = { SHOPPING_CODE_SECRET: "test-secret-for-shopping-codes-000000" }

test("a code's token is stable for its id and salt, and changes with either", () => {
  const token = deriveShoppingCodeToken({ id: "shc1", tokenSalt: "salt" }, env)
  expect(isShoppingCodeToken(token)).toBe(true)
  expect(deriveShoppingCodeToken({ id: "shc1", tokenSalt: "salt" }, env)).toBe(
    token,
  )
  expect(
    deriveShoppingCodeToken({ id: "shc1", tokenSalt: "other" }, env),
  ).not.toBe(token)
  expect(
    deriveShoppingCodeToken({ id: "shc2", tokenSalt: "salt" }, env),
  ).not.toBe(token)
  // Only the hash is stored; it never equals the token.
  expect(hashShoppingCodeToken(token)).toMatch(/^[a-f0-9]{64}$/)
  expect(hashShoppingCodeToken(token)).not.toContain(token)
})

test("codes are https links under /s/ on the customer host", () => {
  expect(buildShoppingCodeUrl("https://chat.ewatrade.com", "abc_DEF-1")).toBe(
    "https://chat.ewatrade.com/s/abc_DEF-1",
  )
  expect(() => buildShoppingCodeUrl("http://chat.example.com", "x")).toThrow()
})

test("malformed tokens are not looked up", () => {
  expect(isShoppingCodeToken("short")).toBe(false)
  expect(isShoppingCodeToken(`${"a".repeat(42)}/`)).toBe(false)
})
