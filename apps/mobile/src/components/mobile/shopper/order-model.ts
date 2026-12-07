/**
 * In-store order on this phone (Workshop mobile/shopper-app 01, H3 server),
 * pure part. The phone keeps the order and a queue of line commands so
 * scanning keeps working offline; `order-sync.ts` sends the queue in order
 * and adopts the server's lines once it is empty.
 *
 * Repeat scans of an item grow its line (`setQuantity`): the server never
 * merges different client lines.
 */

export type ShopOrderStatus = "OPEN" | "SUBMITTED" | "CANCELLED"

/** `shop.orders.lookup` → found item. */
export type ShopLookupItem = {
  offeringId: string
  barcode: string | null
  name: string
  detail: string | null
  unitName: string
  priceMinor: number | null
}

/** A `Line` from `shop.orders.*`. */
export type ServerOrderLine = {
  clientLineId: string
  offeringId: string | null
  barcode: string | null
  name: string
  detail: string | null
  unitName: string
  quantity: number
  unitPriceMinor: number | null
  removedAt: string | Date | null
  createdAt: string | Date
}

export type LocalOrderLine = {
  clientLineId: string
  offeringId: string | null
  barcode: string | null
  /** Null until the server names an item scanned offline. */
  name: string | null
  detail: string | null
  unitName: string | null
  quantity: number
  unitPriceMinor: number | null
  removed: boolean
  /** Not in the shop's catalog: the cashier prices it. */
  unlisted: boolean
  /** Newest first in the list. */
  addedAt: number
}

export type WireOrderCommand =
  | {
      kind: "add"
      commandId: string
      clientLineId: string
      quantity: number
      barcode?: string
      offeringId?: string
      unlisted?: true
    }
  | {
      kind: "setQuantity"
      commandId: string
      clientLineId: string
      quantity: number
    }
  | { kind: "remove" | "restore"; commandId: string; clientLineId: string }

export type LocalOrder = {
  clientOrderId: string
  businessId: string
  currencyCode: string
  /** Null until `shop.orders.create` answered. */
  serverOrderId: string | null
  status: ShopOrderStatus
  till: { token: string; qrValue: string } | null
  createdAt: number
  lines: LocalOrderLine[]
  /** Line commands not yet accepted by the server, oldest first. */
  queue: WireOrderCommand[]
}

export const MAX_LINE_QUANTITY = 999

export function newLocalOrder(input: {
  clientOrderId: string
  businessId: string
  currencyCode: string
  now: number
}): LocalOrder {
  return {
    clientOrderId: input.clientOrderId,
    businessId: input.businessId,
    currencyCode: input.currencyCode,
    serverOrderId: null,
    status: "OPEN",
    till: null,
    createdAt: input.now,
    lines: [],
    queue: [],
  }
}

export function activeOrderLines(order: Pick<LocalOrder, "lines">) {
  return order.lines
    .filter((line) => !line.removed)
    .sort((a, b) => b.addedAt - a.addedAt)
}

function sameItem(
  line: LocalOrderLine,
  item: { offeringId?: string | null; barcode?: string | null },
) {
  if (item.offeringId && line.offeringId)
    return line.offeringId === item.offeringId
  return Boolean(item.barcode && line.barcode === item.barcode)
}

export type ScanInput =
  /** Looked up online: a catalog item. */
  | { kind: "item"; item: ShopLookupItem }
  /** The shopper chose "Add" on an item the shop doesn't list. */
  | { kind: "unlisted"; barcode: string }
  /** Offline: the barcode only; the server fills in the rest. */
  | { kind: "offline"; barcode: string }

export type ScanOutcome = {
  order: LocalOrder
  clientLineId: string
  /** "added" a new line, or "again" grew an existing one. */
  kind: "added" | "again"
  /** Undo for this scan. */
  undo: WireUndo
}

export type WireUndo =
  | { kind: "remove"; clientLineId: string }
  | { kind: "setQuantity"; clientLineId: string; quantity: number }

/** Applies one scan locally and queues its command. */
export function applyScan(
  order: LocalOrder,
  scan: ScanInput,
  ids: { commandId: string; clientLineId: string; now: number },
): ScanOutcome {
  const target =
    scan.kind === "item"
      ? { offeringId: scan.item.offeringId, barcode: scan.item.barcode }
      : { barcode: scan.barcode }
  const existing = order.lines.find(
    (line) => !line.removed && sameItem(line, target),
  )
  if (existing && existing.quantity < MAX_LINE_QUANTITY) {
    const quantity = existing.quantity + 1
    return {
      order: {
        ...order,
        lines: order.lines.map((line) =>
          line.clientLineId === existing.clientLineId
            ? { ...line, quantity, addedAt: ids.now }
            : line,
        ),
        queue: [
          ...order.queue,
          {
            kind: "setQuantity",
            commandId: ids.commandId,
            clientLineId: existing.clientLineId,
            quantity,
          },
        ],
      },
      clientLineId: existing.clientLineId,
      kind: "again",
      undo: {
        kind: "setQuantity",
        clientLineId: existing.clientLineId,
        quantity: existing.quantity,
      },
    }
  }
  const line: LocalOrderLine =
    scan.kind === "item"
      ? {
          clientLineId: ids.clientLineId,
          offeringId: scan.item.offeringId,
          barcode: scan.item.barcode,
          name: scan.item.name,
          detail: scan.item.detail,
          unitName: scan.item.unitName,
          quantity: 1,
          unitPriceMinor: scan.item.priceMinor,
          removed: false,
          unlisted: false,
          addedAt: ids.now,
        }
      : {
          clientLineId: ids.clientLineId,
          offeringId: null,
          barcode: scan.barcode,
          name: null,
          detail: null,
          unitName: null,
          quantity: 1,
          unitPriceMinor: null,
          removed: false,
          unlisted: scan.kind === "unlisted",
          addedAt: ids.now,
        }
  const command: WireOrderCommand =
    scan.kind === "item"
      ? {
          kind: "add",
          commandId: ids.commandId,
          clientLineId: ids.clientLineId,
          quantity: 1,
          offeringId: scan.item.offeringId,
        }
      : {
          kind: "add",
          commandId: ids.commandId,
          clientLineId: ids.clientLineId,
          quantity: 1,
          barcode: scan.barcode,
          // Offline we can't ask first; the cashier prices what isn't listed.
          unlisted: true,
        }
  return {
    order: {
      ...order,
      lines: [...order.lines, line],
      queue: [...order.queue, command],
    },
    clientLineId: ids.clientLineId,
    kind: "added",
    undo: { kind: "remove", clientLineId: ids.clientLineId },
  }
}

/** Quantity change, remove or restore (also an undo). */
export function applyLineChange(
  order: LocalOrder,
  change: WireUndo | { kind: "restore"; clientLineId: string },
  commandId: string,
): LocalOrder {
  const line = order.lines.find(
    (item) => item.clientLineId === change.clientLineId,
  )
  if (!line) return order
  if (change.kind === "setQuantity") {
    const quantity = Math.max(1, Math.min(MAX_LINE_QUANTITY, change.quantity))
    if (quantity === line.quantity && !line.removed) return order
    return {
      ...order,
      lines: order.lines.map((item) =>
        item === line ? { ...item, quantity, removed: false } : item,
      ),
      queue: [
        ...order.queue,
        {
          kind: "setQuantity",
          commandId,
          clientLineId: line.clientLineId,
          quantity,
        },
      ],
    }
  }
  const removed = change.kind === "remove"
  if (line.removed === removed) return order
  return {
    ...order,
    lines: order.lines.map((item) =>
      item === line ? { ...item, removed } : item,
    ),
    queue: [
      ...order.queue,
      { kind: change.kind, commandId, clientLineId: line.clientLineId },
    ],
  }
}

export type OrderSummary = {
  lineCount: number
  itemCount: number
  pricedTotalMinor: number
  missingPriceLineCount: number
}

export function summarizeOrder(order: Pick<LocalOrder, "lines">): OrderSummary {
  const lines = order.lines.filter((line) => !line.removed)
  return {
    lineCount: lines.length,
    itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
    pricedTotalMinor: lines.reduce(
      (sum, line) =>
        sum +
        (line.unitPriceMinor == null ? 0 : line.unitPriceMinor * line.quantity),
      0,
    ),
    missingPriceLineCount: lines.filter((line) => line.unitPriceMinor == null)
      .length,
  }
}

function time(value: string | Date) {
  return typeof value === "string" ? Date.parse(value) : value.getTime()
}

/**
 * The server's lines replace the phone's once nothing is waiting to send.
 * Local `addedAt` is kept for lines the phone already had, so the list
 * doesn't reshuffle after a sync.
 */
export function adoptServerLines(
  order: LocalOrder,
  lines: readonly ServerOrderLine[],
): LocalOrder {
  if (order.queue.length) return order
  const known = new Map(order.lines.map((line) => [line.clientLineId, line]))
  return {
    ...order,
    lines: lines.map((line) => ({
      clientLineId: line.clientLineId,
      offeringId: line.offeringId,
      barcode: line.barcode,
      name: line.name,
      detail: line.detail,
      unitName: line.unitName,
      quantity: line.quantity,
      unitPriceMinor: line.unitPriceMinor,
      removed: line.removedAt != null,
      unlisted: line.offeringId == null,
      addedAt: known.get(line.clientLineId)?.addedAt ?? time(line.createdAt),
    })),
  }
}

/** One accepted command: fill in what the server knows about its line. */
export function acceptCommand(
  order: LocalOrder,
  commandId: string,
  line: ServerOrderLine | null,
): LocalOrder {
  const queue = order.queue.filter((item) => item.commandId !== commandId)
  if (!line) return { ...order, queue }
  return {
    ...order,
    queue,
    lines: order.lines.map((item) =>
      item.clientLineId === line.clientLineId
        ? {
            ...item,
            offeringId: line.offeringId,
            barcode: line.barcode ?? item.barcode,
            name: line.name,
            detail: line.detail,
            unitName: line.unitName,
            unitPriceMinor: line.unitPriceMinor,
            unlisted: line.offeringId == null,
          }
        : item,
    ),
  }
}

/** Name to show for a line (offline scans have none until they sync). */
export function orderLineName(
  line: Pick<LocalOrderLine, "name" | "barcode" | "unlisted">,
) {
  if (line.name && !line.unlisted) return line.name
  if (line.unlisted) return "Not on the shop’s list"
  return line.barcode ? `Item ${line.barcode}` : "Item"
}
