import { expect, test } from "bun:test"
import {
  type HandoffShop,
  type ShopHandoffApi,
  type ShopHandoffDevice,
  buildShopHandoffSignals,
  checkFirstLaunchShopHandoff,
  claimPastedShopHandoff,
  parseHandoffCode,
  referrerHasHandoff,
} from "./shop-handoff-core"

const token = `${"Ab3_-".repeat(8)}xyz`
const shop = (id: string): HandoffShop => ({
  token,
  business: {
    id,
    name: `Shop ${id}`,
    slug: id,
    currencyCode: "NGN",
    logoPath: null,
  },
  experiences: { inStore: true, online: null },
})

function fakeApi(overrides: Partial<ShopHandoffApi> = {}) {
  const calls: string[] = []
  const api: ShopHandoffApi = {
    claimReferrer: async () => {
      calls.push("referrer")
      return { shop: shop("a") }
    },
    claimClipboard: async () => {
      calls.push("clipboard")
      return { shop: shop("b") }
    },
    match: async () => {
      calls.push("match")
      return { candidates: [] }
    },
    confirm: async () => {
      calls.push("confirm")
      return { shop: shop("c") }
    },
    ...overrides,
  }
  return { api, calls }
}

function fakeDevice(
  platform: ShopHandoffDevice["platform"],
  options: { referrer?: string | null; clipboard?: boolean } = {},
) {
  let checked = false
  const device: ShopHandoffDevice = {
    platform,
    wasChecked: () => checked,
    markChecked: () => {
      checked = true
    },
    readInstallReferrer: async () => options.referrer ?? null,
    clipboardHasText: async () => options.clipboard ?? false,
    signals: () => ({ platform }),
  }
  return device
}

const referrer = `ewa_handoff=${token}&utm_source=google-play`

test("Android: the install referrer claims the shop, once per install", async () => {
  const { api, calls } = fakeApi()
  const device = fakeDevice("android", { referrer })
  expect(await checkFirstLaunchShopHandoff(api, device)).toEqual({
    kind: "shop",
    via: "referrer",
    shop: shop("a"),
  })
  expect(calls).toEqual(["referrer"])
  expect(await checkFirstLaunchShopHandoff(api, device)).toEqual({
    kind: "none",
    pasteOffered: false,
    alreadyChecked: true,
  })
  expect(calls).toEqual(["referrer"])
})

test("organic install or a failed claim falls back to the fingerprint match", async () => {
  const { api, calls } = fakeApi({
    claimReferrer: async () => {
      throw new Error("HANDOFF_NOT_FOUND")
    },
    match: async () => ({
      candidates: ["x", "y", "z", "w"].map((id) => ({
        handoffId: id,
        shop: shop(id),
      })),
    }),
  })
  const result = await checkFirstLaunchShopHandoff(
    api,
    fakeDevice("android", { referrer }),
  )
  expect(result.kind).toBe("candidates")
  if (result.kind === "candidates")
    expect(result.candidates.map((c) => c.handoffId)).toEqual(["x", "y", "z"])
  const organic = fakeApi()
  await checkFirstLaunchShopHandoff(
    organic.api,
    fakeDevice("android", { referrer: "utm_source=google-play" }),
  )
  expect(organic.calls).toEqual(["match"])
})

test("iOS offers the paste button when the clipboard has text; errors mean nothing found", async () => {
  const { api } = fakeApi({
    match: async () => {
      throw new Error("offline")
    },
  })
  expect(
    await checkFirstLaunchShopHandoff(
      api,
      fakeDevice("ios", { clipboard: true }),
    ),
  ).toEqual({ kind: "none", pasteOffered: true, alreadyChecked: false })
})

test("pasted text: a code claims; a shop link falls back to its token", async () => {
  const { api } = fakeApi()
  expect(
    await claimPastedShopHandoff(
      api,
      `https://chat.ewatrade.com/s/${token}?h=EWA-7K3Q-9PXD`,
    ),
  ).toEqual({ kind: "shop", via: "clipboard", shop: shop("b") })
  const failing = fakeApi({
    claimClipboard: async () => {
      throw new Error("HANDOFF_NOT_FOUND")
    },
  })
  expect(
    await claimPastedShopHandoff(
      failing.api,
      `https://chat.ewatrade.com/s/${token}?h=EWA-7K3Q-9PXD`,
    ),
  ).toEqual({ kind: "token", token })
  expect(await claimPastedShopHandoff(api, "hello")).toEqual({ kind: "none" })
})

test("parsers and signals", () => {
  expect(parseHandoffCode("code: ewa7k3q9pxd")).toBe("EWA-7K3Q-9PXD")
  expect(parseHandoffCode("EWA-7K3Q-9PXI")).toBeNull()
  expect(referrerHasHandoff(referrer)).toBe(true)
  expect(referrerHasHandoff(encodeURIComponent(referrer))).toBe(true)
  expect(referrerHasHandoff("ewa_handoff=short")).toBe(false)
  expect(
    buildShopHandoffSignals({
      os: "android",
      osVersion: "14",
      locale: "en-NG",
      timeZone: "Africa/Lagos",
      screen: { width: 411.4, height: 914.3 },
    }),
  ).toEqual({
    platform: "android",
    osVersion: "14",
    language: "en-NG",
    timeZone: "Africa/Lagos",
    screen: { width: 411, height: 914 },
  })
  expect(
    buildShopHandoffSignals({
      os: "web",
      osVersion: "17.4",
      locale: null,
      timeZone: null,
      screen: null,
    }).platform,
  ).toBe("other")
})
