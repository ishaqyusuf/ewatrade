import { expect, test } from "bun:test"
import { resolveShopAppLink } from "./shop-app-link"

const TOKEN = "Xc2T5k_2yHqBWIMy-kR86ba_DoGdMhZJi38-8fedphc"
const off = { errandEnabled: false, host: "chat.ewatrade.com" }
const on = { errandEnabled: true, host: "chat.ewatrade.com" }

test("app links to /shop screens open them", () => {
  expect(resolveShopAppLink("ewatrade://shop", off)).toBe("/shop")
  expect(resolveShopAppLink("ewatrade-dev://shop/continue", off)).toBe(
    "/shop/continue",
  )
  expect(
    resolveShopAppLink(`ewatrade-dev://shop/open?token=${TOKEN}`, on),
  ).toBe(`/shop/open?token=${TOKEN}`)
  expect(resolveShopAppLink("/shop/scan", off)).toBe("/shop/scan")
})

test("shop-code links open the shop unless the errand claims them", () => {
  expect(resolveShopAppLink(`https://chat.ewatrade.com/s/${TOKEN}`, off)).toBe(
    `/shop/open?token=${TOKEN}`,
  )
  expect(resolveShopAppLink(`ewatrade://s/${TOKEN}`, off)).toBe(
    `/shop/open?token=${TOKEN}`,
  )
  expect(resolveShopAppLink(`https://chat.ewatrade.com/s/${TOKEN}`, on)).toBe(
    null,
  )
})

test("other links are left alone", () => {
  expect(resolveShopAppLink("ewatrade://r/abc", off)).toBe(null)
  expect(resolveShopAppLink("/shopping/trips", off)).toBe(null)
  expect(resolveShopAppLink("https://example.com/shop", off)).toBe(null)
})
