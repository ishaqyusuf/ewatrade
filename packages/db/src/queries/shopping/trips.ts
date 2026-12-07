import type {
  Prisma,
  PrismaClient,
  ShoppingLinePriceSource,
  ShoppingTripStatus,
} from "../../../generated/prisma/client"
import { runInOwnTransaction } from "../own-transaction"
import type { DbClient } from "../types"
import { ShoppingError } from "./errors"
import {
  shoppingReceiptDifference,
  summarizeShoppingLines,
  unitPriceFromLineTotal,
} from "./money"
import { assertShoppingPhotoOwned } from "./photos"
import {
  assertShoppingPriceMinor,
  getLatestShoppingPrices,
  presentShoppingPrice,
  recordShoppingPrice,
} from "./prices"
import {
  createShoppingProduct,
  requireShoppingProduct,
  shoppingProductSelect,
} from "./products"

type Tx = Prisma.TransactionClient

const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/
function clientId(value: string, label: string) {
  if (!CLIENT_ID.test(value))
    throw new ShoppingError("INVALID_INPUT", `Invalid ${label}.`)
  return value
}
function quantity(value: number) {
  if (!Number.isSafeInteger(value) || value < 1 || value > 100_000)
    throw new ShoppingError("INVALID_INPUT", "Quantity must be at least 1.")
  return value
}

const lineSelect = {
  id: true,
  clientLineId: true,
  productId: true,
  quantity: true,
  unitPriceMinor: true,
  priceSource: true,
  removedAt: true,
  createdAt: true,
  updatedAt: true,
  product: { select: shoppingProductSelect },
} as const
export type ShoppingTripLineView = Prisma.ShoppingTripLineGetPayload<{
  select: typeof lineSelect
}>

const tripSelect = {
  id: true,
  tenantId: true,
  mallId: true,
  shopperUserId: true,
  status: true,
  clientTripId: true,
  currencyCode: true,
  receiptTotalMinor: true,
  receiptPhotoId: true,
  cartTotalMinor: true,
  differenceMinor: true,
  startedAt: true,
  finishedAt: true,
  reconciledAt: true,
  cancelledAt: true,
  reopenedAt: true,
  revision: true,
  mall: { select: { id: true, name: true } },
} as const
export type ShoppingTripRecord = Prisma.ShoppingTripGetPayload<{
  select: typeof tripSelect
}>

/** Who may read or change a trip: its shopper, or an owner/admin. */
export type ShoppingTripViewer = { userId: string; canManage: boolean }

async function lockTrip(
  tx: Tx,
  input: { tenantId: string; tripId: string },
  viewer: ShoppingTripViewer,
) {
  await tx.$queryRaw`SELECT "id" FROM "ShoppingTrip" WHERE "id" = ${input.tripId} AND "tenantId" = ${input.tenantId} FOR UPDATE`
  const trip = await tx.shoppingTrip.findFirst({
    where: { id: input.tripId, tenantId: input.tenantId },
    select: tripSelect,
  })
  if (!trip || (!viewer.canManage && trip.shopperUserId !== viewer.userId))
    throw new ShoppingError("NOT_FOUND", "Trip not found.")
  return trip
}

function event(
  tx: Tx,
  trip: { id: string; tenantId: string },
  kind: Prisma.ShoppingTripEventCreateManyInput["kind"],
  actorUserId: string,
  detail?: Prisma.InputJsonValue,
) {
  return tx.shoppingTripEvent.create({
    data: {
      tenantId: trip.tenantId,
      tripId: trip.id,
      kind,
      actorUserId,
      ...(detail === undefined ? {} : { detail }),
    },
  })
}

/**
 * Starts an OPEN trip, or resumes the shopper's open trip at this mall. A
 * replayed client trip id returns the same trip.
 */
export async function openShoppingTrip(
  db: PrismaClient,
  input: {
    tenantId: string
    mallId: string
    shopperUserId: string
    currencyCode: string
    clientTripId?: string | null
  },
  now = new Date(),
): Promise<{ trip: ShoppingTripRecord; resumed: boolean }> {
  const clientTripId = input.clientTripId
    ? clientId(input.clientTripId, "client trip id")
    : null
  return runInOwnTransaction(db, async (tx) => {
    // One opener at a time per shopper and mall, so two taps never make two trips.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`shopping-trip:${input.tenantId}:${input.shopperUserId}:${input.mallId}`}))`
    if (clientTripId) {
      const replay = await tx.shoppingTrip.findUnique({
        where: {
          tenantId_clientTripId: { tenantId: input.tenantId, clientTripId },
        },
        select: tripSelect,
      })
      if (replay) {
        if (replay.shopperUserId !== input.shopperUserId)
          throw new ShoppingError("NOT_FOUND", "Trip not found.")
        return { trip: replay, resumed: true }
      }
    }
    const mall = await tx.shoppingMall.findFirst({
      where: { id: input.mallId, tenantId: input.tenantId },
      select: { id: true },
    })
    if (!mall) throw new ShoppingError("NOT_FOUND", "Mall not found.")
    await tx.shoppingMall.update({
      where: { id: mall.id },
      data: { lastVisitedAt: now },
    })
    const open = await tx.shoppingTrip.findFirst({
      where: {
        tenantId: input.tenantId,
        mallId: input.mallId,
        shopperUserId: input.shopperUserId,
        status: "OPEN",
      },
      orderBy: { startedAt: "desc" },
      select: tripSelect,
    })
    if (open) return { trip: open, resumed: true }
    const trip = await tx.shoppingTrip.create({
      data: {
        tenantId: input.tenantId,
        mallId: input.mallId,
        shopperUserId: input.shopperUserId,
        currencyCode: input.currencyCode,
        clientTripId,
        startedAt: now,
      },
      select: tripSelect,
    })
    await event(tx, trip, "OPENED", input.shopperUserId)
    return { trip, resumed: false }
  })
}

export type ShoppingLineCommand =
  | {
      kind: "add"
      commandId: string
      clientLineId: string
      quantity: number
      /** Known product, or `newProduct` for an unknown barcode / loose item. */
      productId?: string
      newProduct?: {
        clientProductId: string
        barcode?: string | null
        name?: string | null
        photoId?: string | null
      }
      /** Shelf price typed by the shopper; omitted uses the remembered price. */
      shelfPriceMinor?: number | null
    }
  | { kind: "increment"; commandId: string; clientLineId: string; by: number }
  | {
      kind: "setQuantity"
      commandId: string
      clientLineId: string
      quantity: number
    }
  | {
      kind: "setPrice"
      commandId: string
      clientLineId: string
      /** null clears the price (MISSING). */
      shelfPriceMinor: number | null
    }
  | { kind: "remove"; commandId: string; clientLineId: string }
  | { kind: "restore"; commandId: string; clientLineId: string }

export type ShoppingLineCommandResult = {
  commandId: string
  tripId: string
  /** The line the command touched (an `add` of an already-carted product returns that line). */
  line: ShoppingTripLineView
  replayed: boolean
}

function jsonLine(line: ShoppingTripLineView) {
  return JSON.parse(JSON.stringify(line)) as Prisma.InputJsonValue
}
function reviveLine(value: unknown): ShoppingTripLineView {
  const line = value as ShoppingTripLineView & {
    removedAt: string | null
    createdAt: string
    updatedAt: string
    product: { createdAt: string }
  }
  return {
    ...line,
    removedAt: line.removedAt ? new Date(line.removedAt) : null,
    createdAt: new Date(line.createdAt),
    updatedAt: new Date(line.updatedAt),
    product: { ...line.product, createdAt: new Date(line.product.createdAt) },
  }
}

async function findLine(tx: Tx, tripId: string, clientLineId: string) {
  const line = await tx.shoppingTripLine.findUnique({
    where: { tripId_clientLineId: { tripId, clientLineId } },
    select: lineSelect,
  })
  if (!line) throw new ShoppingError("NOT_FOUND", "Cart line not found.")
  return line
}

/**
 * Applies one cart command exactly once (keyed by the client command id), so
 * offline replay is safe. Only OPEN trips take cart commands; receipt entry
 * changes lines through reconcile.
 */
export async function applyShoppingLineCommand(
  db: PrismaClient,
  input: {
    tenantId: string
    tripId: string
    viewer: ShoppingTripViewer
    command: ShoppingLineCommand
  },
  now = new Date(),
): Promise<ShoppingLineCommandResult> {
  const { command, viewer } = input
  const commandId = clientId(command.commandId, "command id")
  const clientLineId = clientId(command.clientLineId, "client line id")
  return runInOwnTransaction(db, async (tx) => {
    const trip = await lockTrip(tx, input, viewer)
    const replay = await tx.shoppingTripCommand.findUnique({
      where: { tenantId_commandId: { tenantId: input.tenantId, commandId } },
      select: { tripId: true, result: true },
    })
    if (replay) {
      if (replay.tripId !== trip.id)
        throw new ShoppingError(
          "INVALID_INPUT",
          "This command id was used on another trip.",
        )
      return {
        commandId,
        tripId: trip.id,
        line: reviveLine(replay.result),
        replayed: true,
      }
    }
    if (trip.status !== "OPEN")
      throw new ShoppingError(
        "TRIP_NOT_OPEN",
        "This trip is no longer open for changes.",
      )
    const actorUserId = viewer.userId
    let line: ShoppingTripLineView
    switch (command.kind) {
      case "add": {
        const qty = quantity(command.quantity)
        let productId: string
        if (command.newProduct) {
          const { product } = await createShoppingProduct(tx, {
            tenantId: input.tenantId,
            barcode: command.newProduct.barcode,
            name: command.newProduct.name,
            photoId: command.newProduct.photoId,
            clientProductId: clientId(
              command.newProduct.clientProductId,
              "client product id",
            ),
            actorUserId,
          })
          productId = product.id
        } else if (command.productId) {
          productId = (
            await requireShoppingProduct(tx, {
              tenantId: input.tenantId,
              productId: command.productId,
            })
          ).id
        } else
          throw new ShoppingError("INVALID_INPUT", "Choose a product to add.")
        const sameLine = await tx.shoppingTripLine.findUnique({
          where: { tripId_clientLineId: { tripId: trip.id, clientLineId } },
          select: lineSelect,
        })
        // Scanning a product already in the cart adds to that line.
        const existing =
          sameLine ??
          (await tx.shoppingTripLine.findFirst({
            where: { tripId: trip.id, productId, removedAt: null },
            orderBy: { createdAt: "asc" },
            select: lineSelect,
          }))
        let price: {
          unitPriceMinor: number | null
          source: ShoppingLinePriceSource
        }
        if (
          command.shelfPriceMinor !== undefined &&
          command.shelfPriceMinor !== null
        ) {
          price = {
            unitPriceMinor: assertShoppingPriceMinor(command.shelfPriceMinor),
            source: "SHELF",
          }
        } else if (existing?.unitPriceMinor !== null && existing) {
          price = {
            unitPriceMinor: existing.unitPriceMinor,
            source: existing.priceSource,
          }
        } else {
          const known = (
            await getLatestShoppingPrices(tx, {
              tenantId: input.tenantId,
              mallId: trip.mallId,
              productIds: [productId],
            })
          ).get(productId)
          price = known
            ? { unitPriceMinor: known.priceMinor, source: "KNOWN" }
            : { unitPriceMinor: null, source: "MISSING" }
        }
        line = existing
          ? await tx.shoppingTripLine.update({
              where: { id: existing.id },
              data: {
                quantity: existing.removedAt ? qty : existing.quantity + qty,
                removedAt: null,
                unitPriceMinor: price.unitPriceMinor,
                priceSource: price.source,
              },
              select: lineSelect,
            })
          : await tx.shoppingTripLine.create({
              data: {
                tenantId: input.tenantId,
                tripId: trip.id,
                productId,
                clientLineId,
                quantity: qty,
                unitPriceMinor: price.unitPriceMinor,
                priceSource: price.source,
                createdByUserId: actorUserId,
              },
              select: lineSelect,
            })
        if (
          price.source === "SHELF" &&
          price.unitPriceMinor !== null &&
          command.shelfPriceMinor != null
        )
          await recordShoppingPrice(tx, {
            tenantId: input.tenantId,
            mallId: trip.mallId,
            productId,
            priceMinor: price.unitPriceMinor,
            currencyCode: trip.currencyCode,
            source: "SHELF",
            actorUserId,
            observedAt: now,
            tripId: trip.id,
            tripLineId: line.id,
          })
        break
      }
      case "increment": {
        const current = await findLine(tx, trip.id, clientLineId)
        const by = quantity(command.by)
        line = await tx.shoppingTripLine.update({
          where: { id: current.id },
          data: {
            quantity: quantity((current.removedAt ? 0 : current.quantity) + by),
            removedAt: null,
          },
          select: lineSelect,
        })
        break
      }
      case "setQuantity": {
        const current = await findLine(tx, trip.id, clientLineId)
        line = await tx.shoppingTripLine.update({
          where: { id: current.id },
          data: { quantity: quantity(command.quantity) },
          select: lineSelect,
        })
        break
      }
      case "setPrice": {
        const current = await findLine(tx, trip.id, clientLineId)
        const priceMinor =
          command.shelfPriceMinor === null
            ? null
            : assertShoppingPriceMinor(command.shelfPriceMinor)
        line = await tx.shoppingTripLine.update({
          where: { id: current.id },
          data: {
            unitPriceMinor: priceMinor,
            priceSource: priceMinor === null ? "MISSING" : "SHELF",
          },
          select: lineSelect,
        })
        if (priceMinor !== null)
          await recordShoppingPrice(tx, {
            tenantId: input.tenantId,
            mallId: trip.mallId,
            productId: current.productId,
            priceMinor,
            currencyCode: trip.currencyCode,
            source: "SHELF",
            actorUserId,
            observedAt: now,
            tripId: trip.id,
            tripLineId: current.id,
          })
        break
      }
      case "remove":
      case "restore": {
        const current = await findLine(tx, trip.id, clientLineId)
        line = await tx.shoppingTripLine.update({
          where: { id: current.id },
          data: { removedAt: command.kind === "remove" ? now : null },
          select: lineSelect,
        })
        break
      }
    }
    await tx.shoppingTripCommand.create({
      data: {
        tenantId: input.tenantId,
        tripId: trip.id,
        commandId,
        kind: command.kind,
        actorUserId,
        result: jsonLine(line),
      },
    })
    if (trip.reopenedAt || actorUserId !== trip.shopperUserId)
      await event(tx, trip, "LINE_CHANGED", actorUserId, {
        command: command.kind,
        clientLineId,
        quantity: line.quantity,
        unitPriceMinor: line.unitPriceMinor,
      })
    return { commandId, tripId: trip.id, line, replayed: false }
  })
}

async function transition(
  db: PrismaClient,
  input: { tenantId: string; tripId: string; viewer: ShoppingTripViewer },
  from: ShoppingTripStatus[],
  to: ShoppingTripStatus,
  kind: "FINISHED" | "CANCELLED",
  now: Date,
) {
  return runInOwnTransaction(db, async (tx) => {
    const trip = await lockTrip(tx, input, input.viewer)
    if (trip.status === to) return trip
    if (!from.includes(trip.status))
      throw new ShoppingError(
        "TRIP_NOT_OPEN",
        "This trip is no longer open for changes.",
      )
    const updated = await tx.shoppingTrip.update({
      where: { id: trip.id },
      data: {
        status: to,
        revision: { increment: 1 },
        ...(to === "AWAITING_RECEIPT"
          ? { finishedAt: now }
          : { cancelledAt: now }),
      },
      select: tripSelect,
    })
    await event(tx, trip, kind, input.viewer.userId)
    return updated
  })
}

/** Finish shopping: OPEN → AWAITING_RECEIPT (repeat calls are no-ops). */
export function finishShoppingTrip(
  db: PrismaClient,
  input: { tenantId: string; tripId: string; viewer: ShoppingTripViewer },
  now = new Date(),
) {
  return transition(db, input, ["OPEN"], "AWAITING_RECEIPT", "FINISHED", now)
}

export function cancelShoppingTrip(
  db: PrismaClient,
  input: { tenantId: string; tripId: string; viewer: ShoppingTripViewer },
  now = new Date(),
) {
  return transition(db, input, ["OPEN"], "CANCELLED", "CANCELLED", now)
}

export type ShoppingReceiptLineInput = {
  lineId: string
  /** The till's count when it differs from the cart. */
  quantity?: number
  /** Either a unit price or the receipt's line total. */
  unitPriceMinor?: number
  lineTotalMinor?: number
}

/**
 * Receipt entry. Corrected quantities and receipt prices are applied, every
 * priced line gets a RECEIPT price (so receipt prices become the mall's
 * current price), and the difference to the receipt total is stored. A trip
 * still OPEN is finished first. Replays with the same command id are no-ops.
 */
export async function reconcileShoppingTrip(
  db: PrismaClient,
  input: {
    tenantId: string
    tripId: string
    viewer: ShoppingTripViewer
    commandId: string
    receiptTotalMinor: number
    receiptPhotoId?: string | null
    lines: readonly ShoppingReceiptLineInput[]
  },
  now = new Date(),
) {
  const commandId = clientId(input.commandId, "command id")
  const receiptTotalMinor = assertShoppingPriceMinor(input.receiptTotalMinor)
  return runInOwnTransaction(db, async (tx) => {
    const trip = await lockTrip(tx, input, input.viewer)
    const replay = await tx.shoppingTripCommand.findUnique({
      where: { tenantId_commandId: { tenantId: input.tenantId, commandId } },
      select: { tripId: true },
    })
    if (replay) {
      if (replay.tripId !== trip.id)
        throw new ShoppingError(
          "INVALID_INPUT",
          "This command id was used on another trip.",
        )
      return { trip, replayed: true }
    }
    if (trip.status !== "OPEN" && trip.status !== "AWAITING_RECEIPT")
      throw new ShoppingError(
        "TRIP_NOT_AWAITING_RECEIPT",
        trip.status === "RECONCILED"
          ? "This trip is already reconciled. The owner can reopen it."
          : "This trip was cancelled.",
      )
    const receiptPhotoId = input.receiptPhotoId
      ? await assertShoppingPhotoOwned(tx, {
          tenantId: input.tenantId,
          photoId: input.receiptPhotoId,
          kind: "RECEIPT",
        })
      : (trip.receiptPhotoId ?? null)
    const lines = await tx.shoppingTripLine.findMany({
      where: { tripId: trip.id, removedAt: null },
      select: lineSelect,
    })
    const byId = new Map(lines.map((line) => [line.id, line]))
    const changes: Array<Record<string, unknown>> = []
    for (const entry of input.lines) {
      const line = byId.get(entry.lineId)
      if (!line) throw new ShoppingError("NOT_FOUND", "Cart line not found.")
      const qty =
        entry.quantity === undefined ? line.quantity : quantity(entry.quantity)
      const unit =
        entry.unitPriceMinor !== undefined
          ? assertShoppingPriceMinor(entry.unitPriceMinor)
          : entry.lineTotalMinor !== undefined
            ? unitPriceFromLineTotal(
                assertShoppingPriceMinor(entry.lineTotalMinor),
                qty,
              )
            : line.unitPriceMinor
      if (qty !== line.quantity || unit !== line.unitPriceMinor)
        changes.push({
          lineId: line.id,
          from: {
            quantity: line.quantity,
            unitPriceMinor: line.unitPriceMinor,
          },
          to: { quantity: qty, unitPriceMinor: unit },
        })
      byId.set(line.id, { ...line, quantity: qty, unitPriceMinor: unit })
    }
    for (const line of byId.values()) {
      await tx.shoppingTripLine.update({
        where: { id: line.id },
        data: {
          quantity: line.quantity,
          unitPriceMinor: line.unitPriceMinor,
          priceSource: line.unitPriceMinor === null ? "MISSING" : "RECEIPT",
        },
      })
      if (line.unitPriceMinor !== null)
        await recordShoppingPrice(tx, {
          tenantId: input.tenantId,
          mallId: trip.mallId,
          productId: line.productId,
          priceMinor: line.unitPriceMinor,
          currencyCode: trip.currencyCode,
          source: "RECEIPT",
          actorUserId: input.viewer.userId,
          observedAt: now,
          tripId: trip.id,
          tripLineId: line.id,
        })
    }
    const summary = summarizeShoppingLines([...byId.values()])
    const differenceMinor = shoppingReceiptDifference(
      summary.pricedTotalMinor,
      receiptTotalMinor,
    )
    const updated = await tx.shoppingTrip.update({
      where: { id: trip.id },
      data: {
        status: "RECONCILED",
        receiptTotalMinor,
        receiptPhotoId,
        cartTotalMinor: summary.pricedTotalMinor,
        differenceMinor,
        reconciledAt: now,
        ...(trip.finishedAt ? {} : { finishedAt: now }),
        revision: { increment: 1 },
      },
      select: tripSelect,
    })
    if (trip.status === "OPEN")
      await event(tx, trip, "FINISHED", input.viewer.userId)
    await event(tx, trip, "RECONCILED", input.viewer.userId, {
      cartTotalMinor: summary.pricedTotalMinor,
      receiptTotalMinor,
      differenceMinor,
      missingPriceLineCount: summary.missingPriceLineCount,
      changes,
    } as Prisma.InputJsonValue)
    await tx.shoppingTripCommand.create({
      data: {
        tenantId: input.tenantId,
        tripId: trip.id,
        commandId,
        kind: "reconcile",
        actorUserId: input.viewer.userId,
        result: { tripId: trip.id, differenceMinor },
      },
    })
    return { trip: updated, replayed: false }
  })
}

/** Owner fix-up: RECONCILED → AWAITING_RECEIPT; the next reconcile is recorded too. */
export async function reopenShoppingTrip(
  db: PrismaClient,
  input: {
    tenantId: string
    tripId: string
    viewer: ShoppingTripViewer
    reason?: string | null
  },
  now = new Date(),
) {
  if (!input.viewer.canManage)
    throw new ShoppingError(
      "SHOPPING_OWNER_ONLY",
      "Only the business owner or an admin can reopen a trip.",
    )
  return runInOwnTransaction(db, async (tx) => {
    const trip = await lockTrip(tx, input, input.viewer)
    if (trip.status === "AWAITING_RECEIPT" && trip.reopenedAt) return trip
    if (trip.status !== "RECONCILED")
      throw new ShoppingError(
        "TRIP_NOT_RECONCILED",
        "Only a reconciled trip can be reopened.",
      )
    const updated = await tx.shoppingTrip.update({
      where: { id: trip.id },
      data: {
        status: "AWAITING_RECEIPT",
        reopenedAt: now,
        revision: { increment: 1 },
      },
      select: tripSelect,
    })
    await event(tx, trip, "REOPENED", input.viewer.userId, {
      reason: input.reason?.trim().slice(0, 500) || null,
      previous: {
        receiptTotalMinor: trip.receiptTotalMinor,
        cartTotalMinor: trip.cartTotalMinor,
        differenceMinor: trip.differenceMinor,
      },
    })
    return updated
  })
}

/** Trips list: owners see all, a shopper sees their own. Newest first, cursor by id. */
export async function listShoppingTrips(
  db: DbClient,
  input: {
    tenantId: string
    viewer: ShoppingTripViewer
    status?: ShoppingTripStatus
    mallId?: string
    shopperUserId?: string
    cursor?: string
    limit?: number
  },
) {
  const take = Math.min(Math.max(input.limit ?? 30, 1), 100)
  const shopperUserId = input.viewer.canManage
    ? input.shopperUserId
    : input.viewer.userId
  const rows = await db.shoppingTrip.findMany({
    where: {
      tenantId: input.tenantId,
      ...(shopperUserId ? { shopperUserId } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.mallId ? { mallId: input.mallId } : {}),
    },
    orderBy: [{ startedAt: "desc" }, { id: "desc" }],
    ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
    take: take + 1,
    select: {
      ...tripSelect,
      lines: {
        where: { removedAt: null },
        select: { quantity: true, unitPriceMinor: true },
      },
    },
  })
  const page = rows.slice(0, take)
  const shoppers = await shopperNames(
    db,
    page.map((row) => row.shopperUserId),
  )
  return {
    trips: page.map(({ lines, ...trip }) => ({
      ...trip,
      shopper: shoppers.get(trip.shopperUserId) ?? {
        id: trip.shopperUserId,
        name: "Shopper",
      },
      ...summarizeShoppingLines(lines),
    })),
    nextCursor: rows.length > take ? (page.at(-1)?.id ?? null) : null,
  }
}

async function shopperNames(db: DbClient, userIds: string[]) {
  const ids = [...new Set(userIds)]
  if (!ids.length) return new Map<string, { id: string; name: string }>()
  const users = await db.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, displayName: true },
  })
  return new Map(
    users.map((user) => [
      user.id,
      { id: user.id, name: user.displayName || user.name || "Shopper" },
    ]),
  )
}

/** Trip with lines (removed ones flagged), latest prices, totals and, for owners, history. */
export async function getShoppingTripDetail(
  db: DbClient,
  input: { tenantId: string; tripId: string; viewer: ShoppingTripViewer },
  now = new Date(),
) {
  const trip = await db.shoppingTrip.findFirst({
    where: { id: input.tripId, tenantId: input.tenantId },
    select: {
      ...tripSelect,
      lines: { orderBy: { createdAt: "asc" }, select: lineSelect },
    },
  })
  if (
    !trip ||
    (!input.viewer.canManage && trip.shopperUserId !== input.viewer.userId)
  )
    throw new ShoppingError("NOT_FOUND", "Trip not found.")
  const [prices, events, shoppers] = await Promise.all([
    getLatestShoppingPrices(db, {
      tenantId: input.tenantId,
      mallId: trip.mallId,
      productIds: [...new Set(trip.lines.map((line) => line.productId))],
    }),
    db.shoppingTripEvent.findMany({
      where: { tripId: trip.id, tenantId: input.tenantId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        kind: true,
        actorUserId: true,
        detail: true,
        createdAt: true,
      },
    }),
    shopperNames(db, [trip.shopperUserId]),
  ])
  const { lines, ...rest } = trip
  return {
    trip: {
      ...rest,
      shopper: shoppers.get(trip.shopperUserId) ?? {
        id: trip.shopperUserId,
        name: "Shopper",
      },
    },
    lines: lines.map((line) => ({
      ...line,
      latestPrice: presentShoppingPrice(prices.get(line.productId), now),
    })),
    summary: summarizeShoppingLines(lines),
    events,
  }
}
