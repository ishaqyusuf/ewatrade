/**
 * Shop codes on the web (plan 2026-12-07, H4): pure logic shared by the
 * storefront's `/s/<token>` shop pages. No React, no fetch, no storage.
 *
 * An in-store order is kept locally as lines plus a queue of line commands
 * that have not reached the server yet. Scanning keeps working offline (the
 * command waits in the queue); Pay at the till needs a connection.
 */

export type ShopItemView = {
  offeringId: string
  barcode: string | null
  name: string
  detail: string | null
  unitName: string
  priceMinor: number | null
}

/** Server `Line` (H3) as the web reads it. */
export type ServerLine = {
  clientLineId: string
  offeringId: string | null
  barcode: string | null
  name: string
  detail: string | null
  unitName: string
  quantity: number
  unitPriceMinor: number | null
  removedAt: string | Date | null
}

export type WebLine = {
  clientLineId: string
  offeringId: string | null
  barcode: string | null
  /** Null while an offline scan waits for its name. */
  name: string | null
  detail: string | null
  quantity: number
  unitPriceMinor: number | null
  removed: boolean
  /** A command for this line hasn't reached the server yet. */
  waiting: boolean
}

export type LineCommand =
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

export const MAX_LINE_QUANTITY = 999
const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/

export function isClientId(value: string) {
  return CLIENT_ID.test(value)
}

/** 16 url-safe characters from the given random source (crypto in the browser). */
export function newClientId(
  random: (bytes: Uint8Array) => Uint8Array = (bytes) =>
    crypto.getRandomValues(bytes),
) {
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
  return Array.from(
    random(new Uint8Array(16)),
    (byte) => alphabet[byte & 63],
  ).join("")
}

export function fromServerLines(lines: readonly ServerLine[]): WebLine[] {
  return lines.map((line) => ({
    clientLineId: line.clientLineId,
    offeringId: line.offeringId,
    barcode: line.barcode,
    name: line.name,
    detail: line.detail,
    quantity: line.quantity,
    unitPriceMinor: line.unitPriceMinor,
    removed: line.removedAt !== null,
    waiting: false,
  }))
}

function clampQuantity(quantity: number) {
  return Math.min(MAX_LINE_QUANTITY, Math.max(1, Math.round(quantity)))
}

type Ids = { commandId: string; clientLineId: string }

/**
 * A scan (or a typed barcode). Repeat scans of the same item add to its line
 * (`setQuantity`), since the server never merges different client lines.
 * `item` is the lookup result; without it (offline, or the shopper chose to
 * add an item the shop doesn't list) the line waits for the server and the
 * add carries `unlisted` so the cashier can price it.
 */
export function applyScan(
  lines: readonly WebLine[],
  scan: { barcode: string; item?: ShopItemView | null },
  ids: Ids,
): { lines: WebLine[]; command: LineCommand; clientLineId: string } {
  const barcode = scan.barcode.trim()
  const item = scan.item ?? null
  const same = lines.find(
    (line) =>
      !line.removed &&
      (item && line.offeringId
        ? line.offeringId === item.offeringId
        : line.barcode === barcode),
  )
  if (same) {
    const quantity = clampQuantity(same.quantity + 1)
    return {
      clientLineId: same.clientLineId,
      command: {
        kind: "setQuantity",
        commandId: ids.commandId,
        clientLineId: same.clientLineId,
        quantity,
      },
      lines: lines.map((line) =>
        line === same ? { ...line, quantity, waiting: true } : line,
      ),
    }
  }
  const line: WebLine = {
    clientLineId: ids.clientLineId,
    offeringId: item?.offeringId ?? null,
    barcode,
    name: item ? item.name : null,
    detail: item?.detail ?? null,
    quantity: 1,
    unitPriceMinor: item?.priceMinor ?? null,
    removed: false,
    waiting: true,
  }
  return {
    clientLineId: ids.clientLineId,
    command: item
      ? {
          kind: "add",
          commandId: ids.commandId,
          clientLineId: ids.clientLineId,
          quantity: 1,
          offeringId: item.offeringId,
        }
      : {
          kind: "add",
          commandId: ids.commandId,
          clientLineId: ids.clientLineId,
          quantity: 1,
          barcode,
          unlisted: true,
        },
    lines: [...lines, line],
  }
}

export function applyQuantity(
  lines: readonly WebLine[],
  clientLineId: string,
  quantity: number,
  commandId: string,
): { lines: WebLine[]; command: LineCommand } | null {
  const line = lines.find(
    (entry) => entry.clientLineId === clientLineId && !entry.removed,
  )
  if (!line) return null
  const next = clampQuantity(quantity)
  if (next === line.quantity) return null
  return {
    command: { kind: "setQuantity", commandId, clientLineId, quantity: next },
    lines: lines.map((entry) =>
      entry === line ? { ...entry, quantity: next, waiting: true } : entry,
    ),
  }
}

export function applyRemoval(
  lines: readonly WebLine[],
  clientLineId: string,
  removed: boolean,
  commandId: string,
): { lines: WebLine[]; command: LineCommand } | null {
  const line = lines.find((entry) => entry.clientLineId === clientLineId)
  if (!line || line.removed === removed) return null
  return {
    command: { kind: removed ? "remove" : "restore", commandId, clientLineId },
    lines: lines.map((entry) =>
      entry === line ? { ...entry, removed, waiting: true } : entry,
    ),
  }
}

/** The server accepted a command: its line replaces the local one. */
export function reconcileLine(
  lines: readonly WebLine[],
  server: ServerLine,
  queue: readonly LineCommand[],
): WebLine[] {
  const [fresh] = fromServerLines([server])
  if (!fresh) return [...lines]
  const stillWaiting = queue.some(
    (command) => command.clientLineId === server.clientLineId,
  )
  const index = lines.findIndex(
    (line) => line.clientLineId === server.clientLineId,
  )
  if (index < 0) return [...lines, fresh]
  return lines.map((line, at) => {
    if (at !== index) return line
    // A later command for this line is still queued: keep the shopper's
    // newer quantity/removal, take the server's name and price.
    return stillWaiting
      ? {
          ...line,
          offeringId: fresh.offeringId,
          name: fresh.name,
          detail: fresh.detail,
          unitPriceMinor: fresh.unitPriceMinor,
        }
      : fresh
  })
}

/** A queued add the server refused (unknown barcode with nothing recorded). */
export function dropLine(lines: readonly WebLine[], clientLineId: string) {
  return lines.filter((line) => line.clientLineId !== clientLineId)
}

export type OrderTotals = {
  itemCount: number
  lineCount: number
  pricedTotalMinor: number
  /** Lines the cashier prices ("Ask the cashier for the price"). */
  missingPriceLineCount: number
  /** Offline scans whose price shows once they reach the server. */
  waitingPriceLineCount: number
}

export function orderTotals(lines: readonly WebLine[]): OrderTotals {
  const active = lines.filter((line) => !line.removed)
  let pricedTotalMinor = 0
  let missingPriceLineCount = 0
  let waitingPriceLineCount = 0
  for (const line of active) {
    if (line.name === null) waitingPriceLineCount += 1
    else if (line.unitPriceMinor === null) missingPriceLineCount += 1
    else pricedTotalMinor += line.unitPriceMinor * line.quantity
  }
  return {
    itemCount: active.reduce((sum, line) => sum + line.quantity, 0),
    lineCount: active.length,
    pricedTotalMinor,
    missingPriceLineCount,
    waitingPriceLineCount,
  }
}

export function itemsLabel(count: number) {
  return `${count} item${count === 1 ? "" : "s"}`
}

/** Whole amounts without decimals (₦4,600), others with two. */
export function formatShopMoney(minor: number, currencyCode: string) {
  const major = minor / 100
  try {
    return new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency: currencyCode,
      minimumFractionDigits: Number.isInteger(major) ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(major)
  } catch {
    return `${currencyCode} ${major.toFixed(2)}`
  }
}

/** Short human order number from its id (the cashier also scans the QR). */
export function orderNumber(orderId: string) {
  let hash = 0
  for (const character of orderId)
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0
  return String(hash % 10_000).padStart(4, "0")
}

export type ShopPlatform = "ios" | "android" | "other"

/** Coarse platform for the app prompt and the install handoff signals. */
export function platformFromUserAgent(userAgent: string): {
  platform: ShopPlatform
  osVersion: string | null
} {
  const ios = /(?:iPhone|iPad|iPod).*?OS (\d+)(?:_(\d+))?/.exec(userAgent)
  if (ios)
    return {
      platform: "ios",
      osVersion: ios[2] ? `${ios[1]}.${ios[2]}` : (ios[1] ?? null),
    }
  // iPadOS Safari reports itself as a Mac; touch tells them apart (client only).
  const android = /Android (\d+(?:\.\d+)?)/.exec(userAgent)
  if (android) return { platform: "android", osVersion: android[1] ?? null }
  return { platform: "other", osVersion: null }
}

/** Remembered first-visit choice ("app or web"), per browser. */
export const SHOP_ENTRY_CHOICE_KEY = "ewatrade.shop.entry-choice"
export type ShopEntryChoice = "web" | "app"
export function readEntryChoice(value: string | null): ShopEntryChoice | null {
  return value === "web" || value === "app" ? value : null
}

/** Numeric App Store id from the configured App Store link (Smart App Banner). */
export function appStoreIdFromUrl(url: string | null | undefined) {
  const match = /\/id(\d{5,12})(?:[/?#]|$)/.exec(url ?? "")
  return match?.[1] ?? null
}

/** Typed barcode: digits and letters only, as printed under the bars. */
export function normalizeTypedBarcode(value: string) {
  const code = value.replace(/[\s-]/g, "")
  return /^[A-Za-z0-9]{4,64}$/.test(code) ? code : null
}

export type ShopTab = "instore" | "online"
export function shopTabs(experiences: {
  inStore: boolean
  online: unknown
}): ShopTab[] {
  return [
    ...(experiences.inStore ? (["instore"] as const) : []),
    ...(experiences.online ? (["online"] as const) : []),
  ]
}
