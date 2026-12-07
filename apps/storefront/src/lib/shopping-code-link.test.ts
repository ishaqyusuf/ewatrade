import { expect, test } from "bun:test"
import { shoppingAppStoreLinks, shoppingCodeAppUrl } from "./shopping-code-link"

const token = "A".repeat(43)

test("store links are shown only for the real app stores", () => {
  expect(shoppingAppStoreLinks({})).toEqual({ ios: null, android: null })
  expect(
    shoppingAppStoreLinks({
      EWATRADE_IOS_APP_STORE_URL: "https://apps.apple.com/app/id123",
      EWATRADE_ANDROID_PLAY_STORE_URL: "https://evil.example/store",
    }),
  ).toEqual({ ios: "https://apps.apple.com/app/id123", android: null })
})

test("the open-in-app link keeps the token and refuses anything else", () => {
  expect(shoppingCodeAppUrl(token, {})).toBe(`ewatrade://s/${token}`)
  expect(
    shoppingCodeAppUrl(token, { EWATRADE_MOBILE_SCHEME: "ewatrade-dev" }),
  ).toBe(`ewatrade-dev://s/${token}`)
  expect(shoppingCodeAppUrl("javascript:alert(1)", {})).toBeNull()
})
