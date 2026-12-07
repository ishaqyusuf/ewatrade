import { afterEach, expect, mock, test } from "bun:test"

let variant: string | undefined
mock.module("expo-constants", () => ({
  default: {
    get expoConfig() {
      return { extra: { appVariant: variant } }
    },
  },
}))

const { isShoppingErrandEnabled } = await import("./feature-flags")

afterEach(() => {
  variant = undefined
})

test("Shopping errand is on in local, dev and preview builds only", () => {
  for (const [value, enabled] of [
    ["local", true],
    ["development", true],
    ["dev", true],
    ["preview", true],
    ["production", false],
  ] as const) {
    variant = value
    expect(isShoppingErrandEnabled()).toBe(enabled)
  }
})
