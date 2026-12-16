import type {
  PreorderBooking,
  PreorderItem,
  Prisma,
  PrismaClient,
} from "../../../generated/prisma/client"
import { CatalogError } from "../catalog-errors"
import { getConfiguredCatalogOfferingAvailability } from "../catalog-inventory"
import { createCommercialOrderInTransaction } from "../commercial-orders"
import { applyUnbilledCustomerCreditInTransaction } from "../customer-ledger/unbilled-credit"
import { type FinanceActor, assertFinanceManager } from "../finance/access"
import { runInOwnTransaction } from "../own-transaction"
import { PreorderError } from "./errors"
import { effectivePreorderBookingStatus, lockPreorderItem } from "./quota"
import { preorderBookingInclude, preorderBookingMoney } from "./view"

/**
 * Arrival → Orders (P5). A shipment receipt (the existing receive flow) is the
 * only stock-in. Received units are allocated to ACTIVE bookings, first verified
 * first (activatedAt, then booked time); each eligible booking becomes one
 * canonical Commercial Order at its booked price, with shipping as the Order's
 * service charge. Its restricted advances are released and applied to that
 * Order once, as held-credit custody moves: no second cash posting. Bookings
 * that don't fit the arrived units stay ACTIVE (partial arrival).
 */

const ZERO = BigInt(0)
const MAX_CONVERSIONS = 200

export type PreorderConversionBlock =
  | "NOT_ACTIVE"
  | "SHIPPING_NOT_SET"
  | "NOT_ARRIVED"
  | "STOCK_NOT_MAPPED"
  | "NO_CUSTOMER"

function orderClientId(bookingId: string) {
  return `preorder-booking:${bookingId}`
}

async function receivedUnits(
  tx: Prisma.TransactionClient,
  item: { shipmentId: string; shipmentLineId: string },
) {
  const line = await tx.financeShipmentLine.findFirst({
    where: { id: item.shipmentLineId, shipmentId: item.shipmentId },
    select: { receivedQuantity: true, balanceSourceId: true },
  })
  if (!line) return { units: 0, mapped: false }
  return {
    units: Math.floor(Number(line.receivedQuantity.toFixed(0, 1))),
    mapped: line.balanceSourceId !== null,
  }
}

function conversionOrder<
  T extends Pick<PreorderBooking, "activatedAt" | "createdAt" | "id">,
>(bookings: T[]) {
  return [...bookings].sort(
    (a, b) =>
      (a.activatedAt?.getTime() ?? Number.MAX_SAFE_INTEGER) -
        (b.activatedAt?.getTime() ?? Number.MAX_SAFE_INTEGER) ||
      a.createdAt.getTime() - b.createdAt.getTime() ||
      a.id.localeCompare(b.id),
  )
}

// The item lock already provides active and converted totals. Only a
// partial arrival needs an allocation scan. Never reload unrelated plans,
// payments or converted bookings while creating an individual order.
async function lockedBlock(
  tx: Prisma.TransactionClient,
  item: PreorderItem,
  booking: PreorderBooking,
  counts: { activeUnits: number; convertedUnits: number },
): Promise<PreorderConversionBlock | null> {
  if (booking.status !== "ACTIVE") return "NOT_ACTIVE"
  if (item.shippingMode === "LATER" && booking.unitShippingMinor === null)
    return "SHIPPING_NOT_SET"
  const arrival = await receivedUnits(tx, item)
  if (!arrival.mapped) return "STOCK_NOT_MAPPED"
  if (!booking.customerId) return "NO_CUSTOMER"
  let left = arrival.units - counts.convertedUnits
  if (booking.quantity > left) return "NOT_ARRIVED"
  if (counts.activeUnits <= left) return null
  const candidates = await tx.preorderBooking.findMany({
    where: {
      tenantId: item.tenantId,
      itemId: item.id,
      status: "ACTIVE",
      customerId: { not: null },
      ...(item.shippingMode === "LATER"
        ? { unitShippingMinor: { not: null } }
        : {}),
      ...(booking.activatedAt
        ? { activatedAt: { lte: booking.activatedAt } }
        : {}),
    },
    select: { id: true, quantity: true, activatedAt: true, createdAt: true },
  })
  for (const candidate of conversionOrder(candidates)) {
    if (candidate.id === booking.id)
      return candidate.quantity <= left ? null : "NOT_ARRIVED"
    if (candidate.quantity <= left) left -= candidate.quantity
    if (left < booking.quantity) break
  }
  return "NOT_ARRIVED"
}

/**
 * Which bookings can become Orders now. Read-only; `convertPreorderBookings`
 * re-checks everything under the item lock.
 */
async function reviewInTransaction(
  tx: Prisma.TransactionClient,
  input: FinanceActor & { itemId: string },
  now: Date,
) {
  await assertFinanceManager(tx, input)
  // One snapshot for active rows and converted units, even during a
  // concurrent conversion.
  await tx.$queryRaw`SELECT id FROM "PreorderItem" WHERE id = ${input.itemId} AND "tenantId" = ${input.tenantId} FOR SHARE`
  const item = await tx.preorderItem.findFirst({
    where: { id: input.itemId, tenantId: input.tenantId },
  })
  if (!item) throw new PreorderError("NOT_FOUND", "Preorder item not found.")
  const scope = { tenantId: input.tenantId, itemId: item.id }
  const [arrival, bookings, converted] = await Promise.all([
    receivedUnits(tx, item),
    tx.preorderBooking.findMany({
      where: { ...scope, status: "ACTIVE" },
      include: preorderBookingInclude,
    }),
    tx.preorderBooking.aggregate({
      where: { ...scope, status: "CONVERTED" },
      _sum: { quantity: true },
    }),
  ])
  const convertedUnits = converted._sum.quantity ?? 0
  let unitsLeft = Math.max(0, arrival.units - convertedUnits)
  const rows = conversionOrder(bookings).map((booking) => {
    const money = preorderBookingMoney(booking, item, now)
    let block: PreorderConversionBlock | null = null
    if (effectivePreorderBookingStatus(booking, now) !== "ACTIVE")
      block = "NOT_ACTIVE"
    else if (money.shippingPending && item.shippingMode === "LATER")
      block = "SHIPPING_NOT_SET"
    else if (!arrival.mapped) block = "STOCK_NOT_MAPPED"
    else if (!booking.customerId) block = "NO_CUSTOMER"
    else if (booking.quantity > unitsLeft) block = "NOT_ARRIVED"
    if (!block) unitsLeft -= booking.quantity
    return {
      bookingId: booking.id,
      reference: booking.reference,
      customerName: booking.customerName,
      quantity: booking.quantity,
      revision: booking.revision,
      paidMinor: String(money.paidMinor),
      balanceMinor: String(money.balanceMinor),
      eligible: block === null,
      block,
    }
  })
  return {
    itemId: item.id,
    receivedUnits: arrival.units,
    convertedUnits,
    unallocatedUnits: unitsLeft,
    bookings: rows,
  }
}

export type PreorderConversionReview = Awaited<
  ReturnType<typeof reviewInTransaction>
>

export function getPreorderConversionReview(
  db: PrismaClient,
  input: FinanceActor & { itemId: string },
  now = new Date(),
) {
  return runInOwnTransaction(db, (tx) => reviewInTransaction(tx, input, now))
}

export type ConvertPreorderBookingsInput = FinanceActor & {
  itemId: string
  /** Bookings to convert; each must be eligible. Omit for the first 200 eligible bookings in allocation order. */
  bookingIds?: string[]
}

export type PreorderConversionResult = {
  bookingId: string
  reference: string
  outcome: "CONVERTED" | "ALREADY_CONVERTED" | "SKIPPED" | "FAILED"
  orderId: string | null
  orderNumber: string | null
  appliedMinor: string
  message: string | null
}

/** One booking → one Order, in its own transaction under the item lock. */
async function convertOne(
  db: PrismaClient,
  input: FinanceActor & { itemId: string; bookingId: string },
  now: Date,
): Promise<PreorderConversionResult> {
  return runInOwnTransaction(db, async (tx) => {
    await assertFinanceManager(tx, input)
    const { item, counts } = await lockPreorderItem(tx, {
      tenantId: input.tenantId,
      itemId: input.itemId,
      now,
    })
    const booking = await tx.preorderBooking.findFirstOrThrow({
      where: { id: input.bookingId, itemId: item.id, tenantId: item.tenantId },
      include: preorderBookingInclude,
    })
    if (booking.status === "CONVERTED" && booking.orderId) {
      const order = await tx.commercialOrder.findUnique({
        where: { id: booking.orderId },
        select: { orderNumber: true },
      })
      return {
        bookingId: booking.id,
        reference: booking.reference,
        outcome: "ALREADY_CONVERTED",
        orderId: booking.orderId,
        orderNumber: order?.orderNumber ?? null,
        appliedMinor: "0",
        message: null,
      }
    }
    const block = await lockedBlock(tx, item, booking, counts)
    if (block)
      return {
        bookingId: booking.id,
        reference: booking.reference,
        outcome: "SKIPPED",
        orderId: null,
        orderNumber: null,
        appliedMinor: "0",
        message: block,
      }
    const customerId = booking.customerId as string
    const availability = await getConfiguredCatalogOfferingAvailability(tx, {
      offeringId: item.offeringId,
      storeId: item.storeId,
      tenantId: item.tenantId,
    })
    const order = await createCommercialOrderInTransaction(tx, {
      actorUserId: input.actorUserId,
      clientOrderId: orderClientId(booking.id),
      customerId,
      lines: [
        {
          offeringId: item.offeringId,
          quantity: String(booking.quantity),
          trustedUnitPriceMinor: Number(booking.unitPriceMinor),
          expectedConfigurationVersionId: availability.configurationVersionId,
        },
      ],
      notes: `Preorder ${booking.reference}.`,
      schemaVersion: 1,
      serviceChargeMinor:
        booking.unitShippingMinor === null
          ? 0
          : Number(booking.unitShippingMinor) * booking.quantity,
      storeId: item.storeId,
      tenantId: item.tenantId,
    })
    // Release each restriction and apply it to this Order, once.
    let applied = ZERO
    for (const payment of booking.payments) {
      const remaining =
        payment.amountMinor - payment.appliedMinor - payment.refundedMinor
      if (payment.status !== "RESTRICTED" || remaining <= ZERO) continue
      await tx.preorderPayment.update({
        where: { id: payment.id },
        data: {
          status: "APPLIED",
          appliedMinor: payment.appliedMinor + remaining,
        },
      })
      const account = await tx.customerLedgerAccount.findUniqueOrThrow({
        where: { id: payment.ledgerAccountId },
        select: { revision: true },
      })
      await applyUnbilledCustomerCreditInTransaction(tx, {
        tenantId: input.tenantId,
        actorUserId: input.actorUserId,
        bookId: payment.bookId,
        accountId: payment.ledgerAccountId,
        clientCommandId: `preorder-apply:${payment.id}`,
        expectedRevision: account.revision.toString(),
        creditEntryId: payment.creditEntryId,
        amountMinor: remaining.toString(),
        orderId: order.id,
      })
      applied += remaining
    }
    await tx.preorderBooking.update({
      where: { id: booking.id },
      data: {
        status: "CONVERTED",
        orderId: order.id,
        revision: { increment: 1 },
      },
    })
    return {
      bookingId: booking.id,
      reference: booking.reference,
      outcome: "CONVERTED",
      orderId: order.id,
      orderNumber: order.orderNumber,
      appliedMinor: applied.toString(),
      message: null,
    }
  })
}

/**
 * Converts eligible bookings of one item to Orders. Each booking commits on its
 * own, so one stock or ledger refusal doesn't undo the others; a retry converts
 * what is left and reports the rest as already converted.
 */
export async function convertPreorderBookings(
  db: PrismaClient,
  input: ConvertPreorderBookingsInput,
  now = new Date(),
) {
  if (input.bookingIds && input.bookingIds.length > MAX_CONVERSIONS)
    throw new PreorderError("INVALID", "Convert up to 200 bookings at a time.")
  const ids = await runInOwnTransaction(db, async (tx) => {
    if (!input.bookingIds?.length) {
      const review = await reviewInTransaction(tx, input, now)
      return review.bookings
        .filter((row) => row.eligible)
        .slice(0, MAX_CONVERSIONS)
        .map((row) => ({ id: row.bookingId, reference: row.reference }))
    }
    await assertFinanceManager(tx, input)
    const rows = await tx.preorderBooking.findMany({
      where: {
        tenantId: input.tenantId,
        itemId: input.itemId,
        id: { in: input.bookingIds },
      },
      select: { id: true, reference: true },
    })
    const known = new Map(rows.map((row) => [row.id, row]))
    return input.bookingIds.map((id) => {
      const row = known.get(id)
      if (!row) throw new PreorderError("NOT_FOUND", "Booking not found.")
      return row
    })
  })
  const results: PreorderConversionResult[] = []
  for (const { id: bookingId, reference } of ids) {
    try {
      results.push(await convertOne(db, { ...input, bookingId }, now))
    } catch (error) {
      if (!(error instanceof CatalogError || error instanceof PreorderError))
        throw error
      results.push({
        bookingId,
        reference,
        outcome: "FAILED",
        orderId: null,
        orderNumber: null,
        appliedMinor: "0",
        message: error.message,
      })
    }
  }
  const review = await getPreorderConversionReview(db, input, now)
  const attempted = new Set(ids.map((row) => row.id))
  return {
    results,
    review,
    hasMore: review.bookings.some(
      (row) => row.eligible && !attempted.has(row.bookingId),
    ),
  }
}
