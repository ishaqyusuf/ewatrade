import { createHash, createHmac, randomBytes } from "node:crypto"
import type { Prisma, PrismaClient } from "../../../generated/prisma/client"
import { normalizeCatalogCode } from "../catalog-code-lookup"
import { runInOwnTransaction } from "../own-transaction"
import type { DbClient } from "../types"
import { ShoppingError } from "./errors"
import { followShopForOrder } from "./follows"
import { summarizeShoppingLines } from "./money"
import { requireShop } from "./shop"

/**
 * In-store orders (plan 2026-12-07 shop codes, H3): a shopper creates an
 * order at a shop with In-store on, scans items against the business's real
 * catalog, then submits it for the till (locked, with a QR token the cashier
 * scans). Lines change through idempotent client commands (offline-safe).
 * The cashier side (verify, pay, becomes a sale) is H6.
 */

type Tx = Prisma.TransactionClient
type Env = Readonly<Record<string, string | undefined>>

const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/
const MAX_QUANTITY = 999
/** Prefix of the till QR value: `ewatrade-order:<token>`. */
export const SHOP_ORDER_QR_PREFIX = "ewatrade-order:"
// A scanned QR link is never a product code.
const LINK = /^(?:[a-z][a-z0-9+.-]*:|www\.)/i

function clientId(value: string, label: string) {
  if (!CLIENT_ID.test(value))
    throw new ShoppingError("INVALID_INPUT", `Invalid ${label}.`)
  return value
}
function quantityOf(value: number) {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_QUANTITY)
    throw new ShoppingError(
      "INVALID_INPUT",
      `Quantity must be between 1 and ${MAX_QUANTITY}.`,
    )
  return value
}

// ── Catalog lookup ──────────────────────────────────────────────────────────

const offeringSelect = {
  barcode: true,
  inventoryUnit: { select: { name: true } },
  offering: {
    select: {
      id: true,
      name: true,
      pricingPolicy: true,
      fixedPriceMinor: true,
      currencyCode: true,
      catalogItem: { select: { name: true } },
    },
  },
} as const

type OfferingRow = Prisma.ProductUnitOfferingGetPayload<{
  select: typeof offeringSelect
}>

export type ShopItem = {
  offeringId: string
  barcode: string | null
  /** Catalog item name. */
  name: string
  /** Offering name when it differs from the item (size, pack). */
  detail: string | null
  unitName: string
  /** Current price, or null: the UI shows "Ask the cashier for the price". */
  priceMinor: number | null
  priceState: "PRICED" | "MISSING_PRICE"
  currencyCode: string
}

function presentItem(row: OfferingRow, currencyCode: string): ShopItem {
  const { offering } = row
  const priced =
    offering.pricingPolicy === "FIXED" &&
    offering.fixedPriceMinor !== null &&
    offering.fixedPriceMinor >= 0 &&
    offering.currencyCode === currencyCode
  return {
    offeringId: offering.id,
    barcode: row.barcode,
    name: offering.catalogItem.name,
    detail:
      offering.name.trim() &&
      offering.name.trim().toLowerCase() !==
        offering.catalogItem.name.trim().toLowerCase()
        ? offering.name
        : null,
    unitName: row.inventoryUnit.name,
    priceMinor: priced ? offering.fixedPriceMinor : null,
    priceState: priced ? "PRICED" : "MISSING_PRICE",
    currencyCode,
  }
}

const sellable = {
  status: "ACTIVE",
  archivedAt: null,
  catalogItem: { status: "ACTIVE", systemRole: null },
} as const

async function findOffering(
  db: DbClient,
  input: {
    tenantId: string
    barcode?: string | null
    offeringId?: string | null
  },
) {
  if (input.offeringId)
    return db.productUnitOffering.findFirst({
      where: {
        tenantId: input.tenantId,
        offeringId: input.offeringId,
        offering: sellable,
      },
      select: offeringSelect,
    })
  const code = normalizeCatalogCode(input.barcode ?? "")
  if (!code || LINK.test(code)) return null
  return db.productUnitOffering.findFirst({
    where: { tenantId: input.tenantId, barcode: code, offering: sellable },
    select: offeringSelect,
  })
}

/**
 * Scan → the business's sellable product with this barcode and its current
 * price (null price = "Ask the cashier"). Scoped to the business.
 */
export async function lookupShopItem(
  db: DbClient,
  input: { tenantId: string; barcode: string },
  env: Env = process.env,
) {
  const shop = await requireShop(
    db,
    { tenantId: input.tenantId, inStore: true },
    env,
  )
  const row = await findOffering(db, input)
  return row
    ? {
        status: "found" as const,
        item: presentItem(row, shop.business.currencyCode),
      }
    : { status: "unknown" as const, barcode: input.barcode.trim() }
}

// ── Orders ──────────────────────────────────────────────────────────────────

const lineSelect = {
  id: true,
  clientLineId: true,
  offeringId: true,
  barcode: true,
  name: true,
  detail: true,
  unitName: true,
  quantity: true,
  unitPriceMinor: true,
  removedAt: true,
  createdAt: true,
  updatedAt: true,
} as const
export type ShopOrderLineView = Prisma.ShopOrderLineGetPayload<{
  select: typeof lineSelect
}>

const orderSelect = {
  id: true,
  tenantId: true,
  shopperUserId: true,
  status: true,
  clientOrderId: true,
  currencyCode: true,
  tillTokenSalt: true,
  submittedAt: true,
  cancelledAt: true,
  revision: true,
  createdAt: true,
  updatedAt: true,
} as const
type OrderRow = Prisma.ShopOrderGetPayload<{ select: typeof orderSelect }>

function tillSecret(env: Env) {
  const value =
    env.SHOPPING_CODE_SECRET ?? env.BETTER_AUTH_SECRET ?? env.AUTH_SECRET
  if (!value) throw new Error("Authentication secret is required")
  return value
}

/** Derived, so the shopper can show the same QR again; only its hash is stored. */
function deriveTillToken(
  order: { id: string; tillTokenSalt: string },
  env: Env,
) {
  return createHmac("sha256", tillSecret(env))
    .update(`shop-order-till:v1:${order.id}:${order.tillTokenSalt}`)
    .digest("base64url")
}
export function hashShopOrderTillToken(token: string) {
  return createHash("sha256").update(`shop-order-till:${token}`).digest("hex")
}

function presentOrder(row: OrderRow, env: Env) {
  const { tillTokenSalt, ...order } = row
  const token =
    row.status === "SUBMITTED" && tillTokenSalt
      ? deriveTillToken({ id: row.id, tillTokenSalt }, env)
      : null
  return {
    ...order,
    /** SUBMITTED only: what the cashier scans. */
    till: token ? { token, qrValue: `${SHOP_ORDER_QR_PREFIX}${token}` } : null,
  }
}

function summarize(lines: readonly ShopOrderLineView[]) {
  const summary = summarizeShoppingLines(lines)
  return {
    lineCount: summary.lineCount,
    itemCount: summary.itemCount,
    pricedTotalMinor: summary.pricedTotalMinor,
    /** Lines the cashier must price ("Ask the cashier"). */
    missingPriceLineCount: summary.missingPriceLineCount,
  }
}

/**
 * New in-store order (In-store must be on). Replaying the same client order id
 * returns the same order. Creating one keeps the shop in the shopper's list.
 */
export async function createShopOrder(
  db: PrismaClient,
  input: { tenantId: string; shopperUserId: string; clientOrderId: string },
  env: Env = process.env,
  now = new Date(),
) {
  const clientOrderId = clientId(input.clientOrderId, "client order id")
  const shop = await requireShop(
    db,
    { tenantId: input.tenantId, inStore: true },
    env,
  )
  return runInOwnTransaction(db, async (tx) => {
    const earlier = await tx.shopOrder.findUnique({
      where: {
        shopperUserId_clientOrderId: {
          shopperUserId: input.shopperUserId,
          clientOrderId,
        },
      },
      select: orderSelect,
    })
    if (earlier) {
      if (earlier.tenantId !== input.tenantId)
        throw new ShoppingError(
          "INVALID_INPUT",
          "This order id was used at another shop.",
        )
      return { order: presentOrder(earlier, env), created: false }
    }
    const order = await tx.shopOrder.create({
      data: {
        tenantId: input.tenantId,
        shopperUserId: input.shopperUserId,
        clientOrderId,
        currencyCode: shop.business.currencyCode,
        createdAt: now,
      },
      select: orderSelect,
    })
    await followShopForOrder(
      tx,
      { userId: input.shopperUserId, tenantId: input.tenantId },
      now,
    )
    return { order: presentOrder(order, env), created: true }
  })
}

/** The shopper's own order, locked for a change. Someone else's order is NOT_FOUND. */
async function lockOrder(
  tx: Tx,
  input: { orderId: string; shopperUserId: string },
) {
  await tx.$queryRaw`SELECT "id" FROM "ShopOrder" WHERE "id" = ${input.orderId} FOR UPDATE`
  const order = await tx.shopOrder.findFirst({
    where: { id: input.orderId, shopperUserId: input.shopperUserId },
    select: orderSelect,
  })
  if (!order) throw new ShoppingError("NOT_FOUND", "Order not found.")
  return order
}

export type ShopOrderCommand =
  | {
      kind: "add"
      commandId: string
      clientLineId: string
      quantity: number
      /** Scanned barcode, or an offering picked from a list. */
      barcode?: string
      offeringId?: string
      /**
       * The shopper chose to add a barcode the shop doesn't list (or scanned
       * it offline): recorded without an offering or price for the cashier.
       */
      unlisted?: boolean
    }
  | {
      kind: "setQuantity"
      commandId: string
      clientLineId: string
      quantity: number
    }
  | { kind: "remove"; commandId: string; clientLineId: string }
  | { kind: "restore"; commandId: string; clientLineId: string }

function jsonLine(line: ShopOrderLineView) {
  return JSON.parse(JSON.stringify(line)) as Prisma.InputJsonValue
}
function reviveLine(value: unknown): ShopOrderLineView {
  const line = value as ShopOrderLineView & {
    removedAt: string | null
    createdAt: string
    updatedAt: string
  }
  return {
    ...line,
    removedAt: line.removedAt ? new Date(line.removedAt) : null,
    createdAt: new Date(line.createdAt),
    updatedAt: new Date(line.updatedAt),
  }
}

async function findLine(tx: Tx, orderId: string, clientLineId: string) {
  const line = await tx.shopOrderLine.findUnique({
    where: { orderId_clientLineId: { orderId, clientLineId } },
    select: lineSelect,
  })
  if (!line) throw new ShoppingError("NOT_FOUND", "Order line not found.")
  return line
}

/**
 * One line command, applied exactly once per `commandId` (offline replay is
 * safe and returns the first result). Lines are keyed by the client's own
 * line id; the client merges repeat scans of the same item into its line
 * (`setQuantity`). An `add` to an existing client line adds to it. Unknown
 * barcode → ITEM_NOT_FOUND (nothing recorded). Only OPEN orders change.
 */
export async function applyShopOrderCommand(
  db: PrismaClient,
  input: {
    orderId: string
    shopperUserId: string
    command: ShopOrderCommand
  },
  env: Env = process.env,
  now = new Date(),
) {
  const { command } = input
  const commandId = clientId(command.commandId, "command id")
  const clientLineId = clientId(command.clientLineId, "client line id")
  return runInOwnTransaction(db, async (tx) => {
    const order = await lockOrder(tx, input)
    const replay = await tx.shopOrderCommand.findUnique({
      where: { orderId_commandId: { orderId: order.id, commandId } },
      select: { result: true },
    })
    if (replay)
      return {
        commandId,
        orderId: order.id,
        line: reviveLine(replay.result),
        replayed: true,
      }
    if (order.status !== "OPEN")
      throw new ShoppingError(
        "ORDER_NOT_OPEN",
        order.status === "SUBMITTED"
          ? "This order is waiting at the till. Cancel it to make changes."
          : "This order was cancelled.",
      )
    const shop = await requireShop(
      tx,
      { tenantId: order.tenantId, inStore: true },
      env,
    )
    let line: ShopOrderLineView
    switch (command.kind) {
      case "add": {
        const qty = quantityOf(command.quantity)
        const existing = await tx.shopOrderLine.findUnique({
          where: { orderId_clientLineId: { orderId: order.id, clientLineId } },
          select: lineSelect,
        })
        if (existing) {
          line = await tx.shopOrderLine.update({
            where: { id: existing.id },
            data: {
              quantity: quantityOf(
                (existing.removedAt ? 0 : existing.quantity) + qty,
              ),
              removedAt: null,
            },
            select: lineSelect,
          })
          break
        }
        if (!command.barcode && !command.offeringId)
          throw new ShoppingError("INVALID_INPUT", "Scan an item to add.")
        const row = await findOffering(tx, {
          tenantId: order.tenantId,
          barcode: command.barcode,
          offeringId: command.offeringId,
        })
        if (!row && command.unlisted && command.barcode) {
          line = await tx.shopOrderLine.create({
            data: {
              tenantId: order.tenantId,
              orderId: order.id,
              clientLineId,
              offeringId: null,
              barcode: command.barcode.trim(),
              name: "Item not on the shop's list",
              detail: null,
              unitName: "item",
              quantity: qty,
              unitPriceMinor: null,
            },
            select: lineSelect,
          })
          break
        }
        if (!row)
          throw new ShoppingError(
            "ITEM_NOT_FOUND",
            `${shop.business.name} doesn't have this item in its catalog. Ask the cashier.`,
          )
        const item = presentItem(row, order.currencyCode)
        line = await tx.shopOrderLine.create({
          data: {
            tenantId: order.tenantId,
            orderId: order.id,
            clientLineId,
            offeringId: item.offeringId,
            barcode: item.barcode,
            name: item.name,
            detail: item.detail,
            unitName: item.unitName,
            quantity: qty,
            unitPriceMinor: item.priceMinor,
          },
          select: lineSelect,
        })
        break
      }
      case "setQuantity": {
        const current = await findLine(tx, order.id, clientLineId)
        line = await tx.shopOrderLine.update({
          where: { id: current.id },
          data: { quantity: quantityOf(command.quantity), removedAt: null },
          select: lineSelect,
        })
        break
      }
      case "remove":
      case "restore": {
        const current = await findLine(tx, order.id, clientLineId)
        line = await tx.shopOrderLine.update({
          where: { id: current.id },
          data: { removedAt: command.kind === "remove" ? now : null },
          select: lineSelect,
        })
        break
      }
    }
    await tx.shopOrderCommand.create({
      data: {
        tenantId: order.tenantId,
        orderId: order.id,
        commandId,
        kind: command.kind,
        actorUserId: input.shopperUserId,
        result: jsonLine(line),
      },
    })
    await tx.shopOrder.update({
      where: { id: order.id },
      data: { revision: { increment: 1 } },
    })
    return { commandId, orderId: order.id, line, replayed: false }
  })
}

/**
 * Pay at the till: locks the order (SUBMITTED) and returns the QR the cashier
 * scans. Submitting again returns the same QR. Empty orders are refused.
 */
export async function submitShopOrder(
  db: PrismaClient,
  input: { orderId: string; shopperUserId: string },
  env: Env = process.env,
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    const order = await lockOrder(tx, input)
    if (order.status === "SUBMITTED")
      return { order: presentOrder(order, env), replayed: true }
    if (order.status !== "OPEN")
      throw new ShoppingError("ORDER_NOT_OPEN", "This order was cancelled.")
    const active = await tx.shopOrderLine.count({
      where: { orderId: order.id, removedAt: null },
    })
    if (!active)
      throw new ShoppingError("ORDER_EMPTY", "Scan at least one item first.")
    const tillTokenSalt = randomBytes(16).toString("base64url")
    const token = deriveTillToken({ id: order.id, tillTokenSalt }, env)
    const updated = await tx.shopOrder.update({
      where: { id: order.id },
      data: {
        status: "SUBMITTED",
        submittedAt: now,
        tillTokenSalt,
        tillTokenHash: hashShopOrderTillToken(token),
        revision: { increment: 1 },
      },
      select: orderSelect,
    })
    return { order: presentOrder(updated, env), replayed: false }
  })
}

/**
 * "Unlock to add items": a SUBMITTED order goes back to OPEN and its QR stops
 * working (the next Pay at the till issues a new one). Idempotent for OPEN;
 * a cancelled order stays cancelled (ORDER_NOT_OPEN).
 */
export async function reopenShopOrder(
  db: PrismaClient,
  input: { orderId: string; shopperUserId: string },
  env: Env = process.env,
) {
  return runInOwnTransaction(db, async (tx) => {
    const order = await lockOrder(tx, input)
    if (order.status === "OPEN")
      return { order: presentOrder(order, env), replayed: true }
    if (order.status !== "SUBMITTED")
      throw new ShoppingError("ORDER_NOT_OPEN", "This order was cancelled.")
    const updated = await tx.shopOrder.update({
      where: { id: order.id },
      data: {
        status: "OPEN",
        submittedAt: null,
        tillTokenSalt: null,
        tillTokenHash: null,
        revision: { increment: 1 },
      },
      select: orderSelect,
    })
    return { order: presentOrder(updated, env), replayed: false }
  })
}

/** The shopper gives up the order (open or waiting at the till). Idempotent. */
export async function cancelShopOrder(
  db: PrismaClient,
  input: { orderId: string; shopperUserId: string },
  env: Env = process.env,
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    const order = await lockOrder(tx, input)
    if (order.status === "CANCELLED")
      return { order: presentOrder(order, env), replayed: true }
    const updated = await tx.shopOrder.update({
      where: { id: order.id },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        tillTokenSalt: null,
        tillTokenHash: null,
        revision: { increment: 1 },
      },
      select: orderSelect,
    })
    return { order: presentOrder(updated, env), replayed: false }
  })
}

/** The shopper's orders at one shop, newest first, with totals. */
export async function listShopOrders(
  db: DbClient,
  input: {
    tenantId: string
    shopperUserId: string
    status?: "OPEN" | "SUBMITTED" | "CANCELLED"
  },
  env: Env = process.env,
) {
  const rows = await db.shopOrder.findMany({
    where: {
      tenantId: input.tenantId,
      shopperUserId: input.shopperUserId,
      ...(input.status ? { status: input.status } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { ...orderSelect, lines: { select: lineSelect } },
  })
  return {
    orders: rows.map(({ lines, ...row }) => ({
      ...presentOrder(row, env),
      summary: summarize(lines),
    })),
  }
}

/** One of the shopper's orders with its lines (removed ones included, for undo). */
export async function getShopOrder(
  db: DbClient,
  input: { orderId: string; shopperUserId: string },
  env: Env = process.env,
) {
  const row = await db.shopOrder.findFirst({
    where: { id: input.orderId, shopperUserId: input.shopperUserId },
    select: {
      ...orderSelect,
      lines: { select: lineSelect, orderBy: { createdAt: "asc" } },
    },
  })
  if (!row) throw new ShoppingError("NOT_FOUND", "Order not found.")
  const { lines, ...order } = row
  return { order: presentOrder(order, env), lines, summary: summarize(lines) }
}

/**
 * Cashier side (H6) starts here: the business's SUBMITTED order for a scanned
 * till QR value (or bare token), or null. Never another business's order.
 */
export async function findShopOrderByTillCode(
  db: DbClient,
  input: { tenantId: string; scanned: string },
) {
  const value = input.scanned.trim()
  const token = value.startsWith(SHOP_ORDER_QR_PREFIX)
    ? value.slice(SHOP_ORDER_QR_PREFIX.length)
    : value
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null
  const row = await db.shopOrder.findFirst({
    where: {
      tenantId: input.tenantId,
      status: "SUBMITTED",
      tillTokenHash: hashShopOrderTillToken(token),
    },
    select: {
      id: true,
      shopperUserId: true,
      submittedAt: true,
      currencyCode: true,
      lines: { where: { removedAt: null }, select: lineSelect },
    },
  })
  return row ? { ...row, summary: summarize(row.lines) } : null
}
