import { expect, test } from "bun:test"
import { shopPageHref } from "./model"

test("keep shopping goes to /shop only when the design has a shop page", () => {
  expect(shopPageHref([{ key: "home" }, { key: "shop" }])).toBe("/shop")
  expect(shopPageHref([{ key: "home" }, { key: "about" }])).toBe("/")
})
