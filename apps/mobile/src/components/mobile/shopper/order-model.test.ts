import { describe, expect, test } from "bun:test"
import {
  type LocalOrder,
  type ShopLookupItem,
  acceptCommand,
  activeOrderLines,
  adoptServerLines,
  applyLineChange,
  applyScan,
  newLocalOrder,
  orderLineName,
  summarizeOrder,
} from "./order-model"

const milo: ShopLookupItem = {
  offeringId: "off_milo",
  barcode: "6151100000011",
  name: "Milo 400g",
  detail: null,
  unitName: "tin",
  priceMinor: 545_000,
}
const tea: ShopLookupItem = {
  offeringId: "off_tea",
  barcode: "6151100000028",
  name: "Lipton tea",
  detail: null,
  unitName: "pack",
  priceMinor: null,
}

let seq = 0
const ids = () => {
  seq += 1
  return {
    commandId: `cmd_${seq}xxxx`,
    clientLineId: `line_${seq}xxx`,
    now: seq,
  }
}
const order = (): LocalOrder =>
  newLocalOrder({
    clientOrderId: "order_0001",
    businessId: "biz_1",
    currencyCode: "NGN",
    now: 0,
  })

describe("applyScan", () => {
  test("a new item adds a line and queues add by offering", () => {
    const out = applyScan(order(), { kind: "item", item: milo }, ids())
    expect(out.kind).toBe("added")
    expect(out.order.lines).toHaveLength(1)
    expect(out.order.queue[0]).toMatchObject({
      kind: "add",
      offeringId: "off_milo",
      quantity: 1,
    })
    expect(out.undo).toEqual({ kind: "remove", clientLineId: out.clientLineId })
  })

  test("the same item again grows its line with setQuantity", () => {
    const first = applyScan(order(), { kind: "item", item: milo }, ids())
    const again = applyScan(first.order, { kind: "item", item: milo }, ids())
    expect(again.kind).toBe("again")
    expect(again.order.lines).toHaveLength(1)
    expect(again.order.lines[0]?.quantity).toBe(2)
    expect(again.order.queue[1]).toMatchObject({
      kind: "setQuantity",
      clientLineId: first.clientLineId,
      quantity: 2,
    })
    expect(again.undo).toEqual({
      kind: "setQuantity",
      clientLineId: first.clientLineId,
      quantity: 1,
    })
  })

  test("an offline scan matches an earlier line by barcode", () => {
    const first = applyScan(order(), { kind: "item", item: milo }, ids())
    const offline = applyScan(
      first.order,
      { kind: "offline", barcode: milo.barcode ?? "" },
      ids(),
    )
    expect(offline.kind).toBe("again")
    expect(offline.order.lines[0]?.quantity).toBe(2)
  })

  test("offline and unlisted scans send the barcode, priced by the cashier", () => {
    const out = applyScan(order(), { kind: "unlisted", barcode: "123" }, ids())
    expect(out.order.queue[0]).toMatchObject({
      kind: "add",
      barcode: "123",
      unlisted: true,
    })
    const line = out.order.lines[0]
    expect(line?.unlisted).toBe(true)
    expect(line && orderLineName(line)).toBe("Not on the shop’s list")
  })

  test("a removed line isn't grown by a new scan", () => {
    const first = applyScan(order(), { kind: "item", item: milo }, ids())
    const removed = applyLineChange(
      first.order,
      { kind: "remove", clientLineId: first.clientLineId },
      "cmd_remove01",
    )
    const again = applyScan(removed, { kind: "item", item: milo }, ids())
    expect(again.kind).toBe("added")
    expect(activeOrderLines(again.order)).toHaveLength(1)
  })
})

describe("line changes and summary", () => {
  test("remove, restore and quantity queue their commands", () => {
    const a = applyScan(order(), { kind: "item", item: milo }, ids())
    const b = applyScan(a.order, { kind: "item", item: tea }, ids())
    const qty = applyLineChange(
      b.order,
      { kind: "setQuantity", clientLineId: a.clientLineId, quantity: 3 },
      "cmd_qty0001",
    )
    expect(summarizeOrder(qty)).toEqual({
      lineCount: 2,
      itemCount: 4,
      pricedTotalMinor: 3 * 545_000,
      missingPriceLineCount: 1,
    })
    const removed = applyLineChange(
      qty,
      { kind: "remove", clientLineId: b.clientLineId },
      "cmd_rm00001",
    )
    expect(summarizeOrder(removed).missingPriceLineCount).toBe(0)
    const restored = applyLineChange(
      removed,
      { kind: "restore", clientLineId: b.clientLineId },
      "cmd_rs00001",
    )
    expect(restored.queue.map((item) => item.kind)).toEqual([
      "add",
      "add",
      "setQuantity",
      "remove",
      "restore",
    ])
    // A no-op change queues nothing.
    expect(
      applyLineChange(
        restored,
        { kind: "restore", clientLineId: b.clientLineId },
        "cmd_noop001",
      ),
    ).toBe(restored)
  })

  test("quantity is clamped to 1–999", () => {
    const a = applyScan(order(), { kind: "item", item: milo }, ids())
    const big = applyLineChange(
      a.order,
      { kind: "setQuantity", clientLineId: a.clientLineId, quantity: 5000 },
      "cmd_big0001",
    )
    expect(big.lines[0]?.quantity).toBe(999)
  })

  test("newest scans list first", () => {
    const a = applyScan(order(), { kind: "item", item: milo }, ids())
    const b = applyScan(a.order, { kind: "item", item: tea }, ids())
    expect(activeOrderLines(b.order).map((l) => l.offeringId)).toEqual([
      "off_tea",
      "off_milo",
    ])
    const again = applyScan(b.order, { kind: "item", item: milo }, ids())
    expect(activeOrderLines(again.order)[0]?.offeringId).toBe("off_milo")
  })
})

describe("sync", () => {
  test("an accepted offline add fills in the server's name and price", () => {
    const out = applyScan(order(), { kind: "offline", barcode: "999" }, ids())
    const command = out.order.queue[0]
    if (!command) throw new Error("queued")
    const accepted = acceptCommand(out.order, command.commandId, {
      clientLineId: out.clientLineId,
      offeringId: "off_x",
      barcode: "999",
      name: "Peak milk",
      detail: null,
      unitName: "tin",
      quantity: 1,
      unitPriceMinor: 90_000,
      removedAt: null,
      createdAt: new Date(0),
    })
    expect(accepted.queue).toHaveLength(0)
    expect(accepted.lines[0]).toMatchObject({
      name: "Peak milk",
      unitPriceMinor: 90_000,
      unlisted: false,
    })
  })

  test("server lines replace local ones only when nothing is waiting", () => {
    const out = applyScan(order(), { kind: "item", item: milo }, ids())
    const server = [
      {
        clientLineId: out.clientLineId,
        offeringId: "off_milo",
        barcode: milo.barcode,
        name: "Milo 400g",
        detail: null,
        unitName: "tin",
        quantity: 4,
        unitPriceMinor: 545_000,
        removedAt: null,
        createdAt: "2026-12-07T10:00:00.000Z",
      },
    ]
    expect(adoptServerLines(out.order, server)).toBe(out.order)
    const sent = { ...out.order, queue: [] }
    const adopted = adoptServerLines(sent, server)
    expect(adopted.lines[0]?.quantity).toBe(4)
    expect(adopted.lines[0]?.addedAt).toBe(out.order.lines[0]?.addedAt)
  })
})
