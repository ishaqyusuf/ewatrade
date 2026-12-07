import { describe, expect, test } from "bun:test"
import {
  type ShopItemView,
  type WebLine,
  appStoreIdFromUrl,
  applyQuantity,
  applyRemoval,
  applyScan,
  dropLine,
  formatShopMoney,
  isClientId,
  newClientId,
  normalizeTypedBarcode,
  orderTotals,
  platformFromUserAgent,
  readEntryChoice,
  reconcileLine,
  shopTabs,
} from "./core"

const eggs: ShopItemView = {
  offeringId: "off_eggs",
  barcode: "6151234500010",
  name: "Eggs",
  detail: "Big",
  unitName: "Egg",
  priceMinor: 20_000,
}
const feed: ShopItemView = {
  offeringId: "off_feed",
  barcode: "6151234500041",
  name: "Grower feed 25kg",
  detail: null,
  unitName: "Bag",
  priceMinor: null,
}
let n = 0
const ids = () => {
  n += 1
  return { commandId: `cmd_000${n}`, clientLineId: `line_000${n}` }
}

describe("applyScan", () => {
  test("a new item adds a line by offering", () => {
    const result = applyScan(
      [],
      { barcode: eggs.barcode ?? "", item: eggs },
      ids(),
    )
    expect(result.lines).toHaveLength(1)
    expect(result.lines[0]).toMatchObject({
      name: "Eggs",
      quantity: 1,
      unitPriceMinor: 20_000,
      waiting: true,
    })
    expect(result.command).toMatchObject({
      kind: "add",
      offeringId: "off_eggs",
      quantity: 1,
    })
  })

  test("scanning the same item again raises its quantity", () => {
    const first = applyScan([], { barcode: "6151234500010", item: eggs }, ids())
    const second = applyScan(
      first.lines,
      { barcode: "6151234500010", item: eggs },
      ids(),
    )
    expect(second.lines).toHaveLength(1)
    expect(second.lines[0]?.quantity).toBe(2)
    expect(second.command).toMatchObject({
      kind: "setQuantity",
      clientLineId: first.clientLineId,
      quantity: 2,
    })
  })

  test("offline scans wait as unlisted adds and merge by barcode", () => {
    const first = applyScan([], { barcode: " 6151234500027 " }, ids())
    expect(first.lines[0]).toMatchObject({
      name: null,
      barcode: "6151234500027",
    })
    expect(first.command).toMatchObject({
      kind: "add",
      barcode: "6151234500027",
      unlisted: true,
    })
    const again = applyScan(first.lines, { barcode: "6151234500027" }, ids())
    expect(again.lines).toHaveLength(1)
    expect(again.command.kind).toBe("setQuantity")
  })

  test("a removed line is not reused", () => {
    const first = applyScan([], { barcode: "x", item: eggs }, ids())
    const removed = applyRemoval(
      first.lines,
      first.clientLineId,
      true,
      "cmd_rm001",
    )
    const again = applyScan(
      removed?.lines ?? [],
      { barcode: "x", item: eggs },
      ids(),
    )
    expect(again.lines).toHaveLength(2)
    expect(again.command.kind).toBe("add")
  })
})

describe("line edits", () => {
  const base = applyScan([], { barcode: "a", item: eggs }, ids())
  test("quantity is clamped and unchanged values make no command", () => {
    expect(
      applyQuantity(base.lines, base.clientLineId, 1, "cmd_q0001"),
    ).toBeNull()
    const set = applyQuantity(base.lines, base.clientLineId, 5000, "cmd_q0002")
    expect(set?.lines[0]?.quantity).toBe(999)
    expect(applyQuantity(base.lines, "missing", 2, "cmd_q0003")).toBeNull()
  })
  test("remove and restore", () => {
    const removed = applyRemoval(
      base.lines,
      base.clientLineId,
      true,
      "cmd_r0001",
    )
    expect(removed?.command.kind).toBe("remove")
    expect(removed?.lines[0]?.removed).toBe(true)
    const restored = applyRemoval(
      removed?.lines ?? [],
      base.clientLineId,
      false,
      "cmd_r0002",
    )
    expect(restored?.command.kind).toBe("restore")
    expect(dropLine(base.lines, base.clientLineId)).toEqual([])
  })
})

describe("reconcileLine", () => {
  const offline = applyScan([], { barcode: "6151234500041" }, ids())
  const server = {
    clientLineId: offline.clientLineId,
    offeringId: "off_feed",
    barcode: "6151234500041",
    name: "Grower feed 25kg",
    detail: null,
    unitName: "Bag",
    quantity: 1,
    unitPriceMinor: null,
    removedAt: null,
  }
  test("the server line replaces the waiting one", () => {
    const [line] = reconcileLine(offline.lines, server, [])
    expect(line).toMatchObject({ name: "Grower feed 25kg", waiting: false })
  })
  test("a newer queued command keeps the shopper's quantity", () => {
    const bumped = applyScan(offline.lines, { barcode: "6151234500041" }, ids())
    const [line] = reconcileLine(bumped.lines, server, [bumped.command])
    expect(line).toMatchObject({
      name: "Grower feed 25kg",
      quantity: 2,
      waiting: true,
    })
  })
})

describe("orderTotals", () => {
  test("priced total, missing prices and waiting scans", () => {
    let lines: WebLine[] = []
    for (const scan of [
      { barcode: "1", item: eggs },
      { barcode: "1", item: eggs },
      { barcode: "2", item: feed },
      { barcode: "3" },
    ])
      lines = applyScan(lines, scan, ids()).lines
    expect(orderTotals(lines)).toEqual({
      itemCount: 4,
      lineCount: 3,
      pricedTotalMinor: 40_000,
      missingPriceLineCount: 1,
      waitingPriceLineCount: 1,
    })
  })
})

describe("helpers", () => {
  test("client ids", () => {
    const id = newClientId()
    expect(id).toHaveLength(16)
    expect(isClientId(id)).toBe(true)
    expect(isClientId("short")).toBe(false)
  })
  test("money", () => {
    expect(formatShopMoney(460_000, "NGN")).toBe("₦4,600")
    expect(formatShopMoney(12_345, "NGN")).toBe("₦123.45")
  })
  test("platform", () => {
    expect(
      platformFromUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15",
      ),
    ).toEqual({ platform: "ios", osVersion: "17.4" })
    expect(
      platformFromUserAgent(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/131",
      ),
    ).toEqual({ platform: "android", osVersion: "14" })
    expect(platformFromUserAgent("Mozilla/5.0 (Macintosh)").platform).toBe(
      "other",
    )
  })
  test("store id, typed barcode, entry choice, tabs", () => {
    expect(
      appStoreIdFromUrl("https://apps.apple.com/ng/app/ewatrade/id6741234567"),
    ).toBe("6741234567")
    expect(appStoreIdFromUrl(null)).toBeNull()
    expect(normalizeTypedBarcode(" 615 1234-500010 ")).toBe("6151234500010")
    expect(normalizeTypedBarcode("ab")).toBeNull()
    expect(readEntryChoice("web")).toBe("web")
    expect(readEntryChoice("other")).toBeNull()
    expect(shopTabs({ inStore: true, online: { storefrontUrl: "x" } })).toEqual(
      ["instore", "online"],
    )
    expect(shopTabs({ inStore: false, online: null })).toEqual([])
  })
})
