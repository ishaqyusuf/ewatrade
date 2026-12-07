import { expect, test } from "bun:test"
import {
  type FirstLaunchDeps,
  linkBypassesWelcome,
  resolveFirstLaunchRoute,
} from "./first-launch-core"
import type { HandoffShop, ShopHandoffCheck } from "./shop-handoff-core"

const shop: HandoffShop = {
  token: `${"Ab3_-".repeat(8)}xyz`,
  business: {
    id: "b1",
    name: "Freshmart Lekki",
    slug: "freshmart",
    currencyCode: "NGN",
    logoPath: null,
  },
  experiences: { inStore: true, online: null },
}

function deps(over: Partial<FirstLaunchDeps> = {}) {
  const calls = { handoff: 0 }
  const d: FirstLaunchDeps = {
    returningUser: false,
    welcomeSeen: async () => false,
    checkShopHandoff: async () => {
      calls.handoff += 1
      return { kind: "none", pasteOffered: false, alreadyChecked: false }
    },
    handoffTimeoutMs: 50,
    ...over,
  }
  return { d, calls }
}

test("fresh install with no shop handoff shows the welcome steps", async () => {
  const { d } = deps()
  expect(await resolveFirstLaunchRoute(d)).toEqual({ kind: "welcome" })
})

test("an exact referrer shop skips the steps for /shop/continue", async () => {
  const check: ShopHandoffCheck = { kind: "shop", via: "referrer", shop }
  const { d } = deps({ checkShopHandoff: async () => check })
  expect(await resolveFirstLaunchRoute(d)).toEqual({
    kind: "shop",
    handoff: check,
  })
})

test("fingerprint candidates skip the steps for /shop/continue", async () => {
  const check: ShopHandoffCheck = {
    kind: "candidates",
    candidates: [{ handoffId: "h1", shop }],
    pasteOffered: false,
  }
  const { d } = deps({ checkShopHandoff: async () => check })
  expect((await resolveFirstLaunchRoute(d)).kind).toBe("shop")
})

test("an empty candidate list or a paste offer alone still shows the steps", async () => {
  const empty = deps({
    checkShopHandoff: async () => ({
      kind: "candidates",
      candidates: [],
      pasteOffered: true,
    }),
  })
  expect((await resolveFirstLaunchRoute(empty.d)).kind).toBe("welcome")
  const paste = deps({
    checkShopHandoff: async () => ({
      kind: "none",
      pasteOffered: true,
      alreadyChecked: false,
    }),
  })
  expect((await resolveFirstLaunchRoute(paste.d)).kind).toBe("welcome")
})

test("returning users and seen steps go straight to login without a handoff call", async () => {
  const returning = deps({ returningUser: true })
  expect(await resolveFirstLaunchRoute(returning.d)).toEqual({ kind: "login" })
  expect(returning.calls.handoff).toBe(0)

  const seen = deps({ welcomeSeen: async () => true })
  expect(await resolveFirstLaunchRoute(seen.d)).toEqual({ kind: "login" })
  expect(seen.calls.handoff).toBe(0)
})

test("unreadable storage goes to login rather than trapping anyone", async () => {
  const { d } = deps({
    welcomeSeen: async () => {
      throw new Error("storage")
    },
  })
  expect(await resolveFirstLaunchRoute(d)).toEqual({ kind: "login" })
})

test("a failing or slow handoff check falls back to the steps", async () => {
  const failing = deps({
    checkShopHandoff: async () => {
      throw new Error("offline")
    },
  })
  expect((await resolveFirstLaunchRoute(failing.d)).kind).toBe("welcome")

  const slow = deps({
    checkShopHandoff: () =>
      new Promise((resolve) =>
        setTimeout(() => resolve({ kind: "shop", via: "referrer", shop }), 500),
      ),
    handoffTimeoutMs: 20,
  })
  expect((await resolveFirstLaunchRoute(slow.d)).kind).toBe("welcome")
})

test("only a first-launch link to a real route bypasses the steps", () => {
  expect(linkBypassesWelcome(true, "/shopping-join?token=abc")).toBe(true)
  expect(linkBypassesWelcome(true, "/r/abc")).toBe(true)
  expect(linkBypassesWelcome(true, "/")).toBe(false)
  expect(linkBypassesWelcome(true, "/?x=1")).toBe(false)
  expect(linkBypassesWelcome(false, "/shopping-join?token=abc")).toBe(false)
})
