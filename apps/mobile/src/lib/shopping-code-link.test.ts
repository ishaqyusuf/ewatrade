import { expect, test } from "bun:test"
import {
  resolveShoppingCodeLink,
  shoppingCodeTokenFromUrl,
} from "./shopping-code-link"

const token = `${"Ab3_-".repeat(8)}xyz`
const host = "chat.ewatrade.com"

test("reads the token from https and app-scheme shopping links only", () => {
  expect(shoppingCodeTokenFromUrl(`https://${host}/s/${token}`, host)).toBe(
    token,
  )
  expect(shoppingCodeTokenFromUrl(`ewatrade://s/${token}`, host)).toBe(token)
  expect(shoppingCodeTokenFromUrl(`ewatrade-dev://s/${token}/`, host)).toBe(
    token,
  )
  expect(
    shoppingCodeTokenFromUrl(`https://evil.example/s/${token}`, host),
  ).toBeNull()
  expect(
    shoppingCodeTokenFromUrl(`https://${host}/r/${token}`, host),
  ).toBeNull()
  expect(shoppingCodeTokenFromUrl(`https://${host}/s/short`, host)).toBeNull()
})

test("routes to the join step only while Shopping is enabled", () => {
  const link = `https://${host}/s/${token}`
  expect(resolveShoppingCodeLink(link, { enabled: true, host })).toBe(
    `/shopping-join?token=${token}`,
  )
  expect(resolveShoppingCodeLink(link, { enabled: false, host })).toBeNull()
})
