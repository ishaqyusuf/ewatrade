import { describe, expect, test } from "bun:test"
import {
  type LocalOrder,
  type ServerOrderLine,
  applyScan,
  newLocalOrder,
} from "./order-model"
import { type OrderSyncPorts, syncOrder } from "./order-sync"

function holder(initial: LocalOrder) {
  let value = initial
  return {
    read: () => value,
    write: (update: (order: LocalOrder) => LocalOrder) => {
      value = update(value)
    },
    get value() {
      return value
    },
  }
}

const serverLine = (over: Partial<ServerOrderLine>): ServerOrderLine => ({
  clientLineId: "line_a0000",
  offeringId: "off_1",
  barcode: "111",
  name: "Peak milk",
  detail: null,
  unitName: "tin",
  quantity: 1,
  unitPriceMinor: 90_000,
  removedAt: null,
  createdAt: new Date(0),
  ...over,
})

function scanned() {
  const start = newLocalOrder({
    clientOrderId: "order_0001",
    businessId: "biz_1",
    currencyCode: "NGN",
    now: 0,
  })
  return applyScan(
    start,
    { kind: "offline", barcode: "111" },
    { commandId: "cmd_a0000", clientLineId: "line_a0000", now: 1 },
  ).order
}

const offlineError = new Error("Network request failed")
const coded = (code: string) =>
  Object.assign(new Error(code), { data: { shoppingErrorCode: code } })

describe("syncOrder", () => {
  test("creates the order, sends the queue, adopts the server", async () => {
    const order = holder(scanned())
    const calls: string[] = []
    const ports: OrderSyncPorts = {
      create: async () => {
        calls.push("create")
        return { id: "ord_1", status: "OPEN", till: null }
      },
      command: async ({ command }) => {
        calls.push(command.kind)
        return { line: serverLine({}) }
      },
      detail: async () => {
        calls.push("detail")
        return {
          order: { status: "OPEN", till: null },
          lines: [serverLine({ quantity: 2 })],
        }
      },
    }
    expect(await syncOrder(order.read, order.write, ports)).toBe("synced")
    expect(calls).toEqual(["create", "add", "detail"])
    expect(order.value.serverOrderId).toBe("ord_1")
    expect(order.value.queue).toHaveLength(0)
    expect(order.value.lines[0]).toMatchObject({
      name: "Peak milk",
      quantity: 2,
    })
  })

  test("offline keeps the queue", async () => {
    const order = holder({ ...scanned(), serverOrderId: "ord_1" })
    const ports: OrderSyncPorts = {
      create: async () => {
        throw new Error("unexpected")
      },
      command: async () => {
        throw offlineError
      },
      detail: async () => {
        throw new Error("unexpected")
      },
    }
    expect(await syncOrder(order.read, order.write, ports)).toBe("offline")
    expect(order.value.queue).toHaveLength(1)
  })

  test("an order submitted elsewhere drops the queue and takes its status", async () => {
    const order = holder({ ...scanned(), serverOrderId: "ord_1" })
    const ports: OrderSyncPorts = {
      create: async () => {
        throw new Error("unexpected")
      },
      command: async () => {
        throw coded("ORDER_NOT_OPEN")
      },
      detail: async () => ({
        order: {
          status: "SUBMITTED",
          till: { token: "t", qrValue: "ewatrade-order:t" },
        },
        lines: [],
      }),
    }
    expect(await syncOrder(order.read, order.write, ports)).toBe("synced")
    expect(order.value.status).toBe("SUBMITTED")
    expect(order.value.queue).toHaveLength(0)
  })

  test("a command the server refuses is dropped, the rest still send", async () => {
    const two = applyScan(
      scanned(),
      { kind: "offline", barcode: "222" },
      { commandId: "cmd_b0000", clientLineId: "line_b0000", now: 2 },
    ).order
    const order = holder({ ...two, serverOrderId: "ord_1" })
    const sent: string[] = []
    const ports: OrderSyncPorts = {
      create: async () => {
        throw new Error("unexpected")
      },
      command: async ({ command }) => {
        sent.push(command.commandId)
        if (command.commandId === "cmd_a0000") throw coded("ITEM_NOT_FOUND")
        return { line: serverLine({ clientLineId: "line_b0000" }) }
      },
      detail: async () => ({
        order: { status: "OPEN", till: null },
        lines: [serverLine({ clientLineId: "line_b0000" })],
      }),
    }
    expect(await syncOrder(order.read, order.write, ports)).toBe("synced")
    expect(sent).toEqual(["cmd_a0000", "cmd_b0000"])
    expect(order.value.lines.map((line) => line.clientLineId)).toEqual([
      "line_b0000",
    ])
  })
})
