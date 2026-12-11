import type { Prisma, PrismaClient } from "../../../generated/prisma/client"
import { CatalogError } from "../catalog-errors"
import { getConfiguredCatalogOfferingAvailability } from "../catalog-inventory"
import { createCommercialOrderInTransaction } from "../commercial-orders"
import { applyUnbilledCustomerCreditInTransaction } from "../customer-ledger/unbilled-credit"
import { type FinanceActor, assertFinanceManager } from "../finance/access"
import { runInOwnTransaction } from "../own-transaction"
import { PreorderError } from "./errors"
import { effectivePreorderBookingStatus, lockPreorderItem } from "./quota"
import {
  type PreorderBookingWithMoney,
  preorderBookingInclude,
  preorderBookingMoney,
} from "./view"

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
const COMMAND = /^[A-Za-z0-9:_-]{8,100}$/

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

function conversionOrder(bookings: PreorderBookingWithMoney[]) {
  return [...bookings].sort(
    (a, b) =>
      (a.activatedAt?.getTime() ?? Number.MAX_SAFE_INTEGER) -
        (b.activatedAt?.getTime() ?? Number.MAX_SAFE_INTEGER) ||
      a.createdAt.getTime() - b.createdAt.getTime() ||
      a.id.localeCompare(b.id),
  )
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
  const item = await tx.preorderItem.findFirst({
    where: { id: input.itemId, tenantId: input.tenantId },
  })
  if (!item) throw new PreorderError("NOT_FOUND", "Preorder item not found.")
  const [arrival, bookings] = await Promise.all([
    receivedUnits(tx, item),
    tx.preorderBooking.findMany({
      where: { itemId: item.id, status: { in: ["ACTIVE", "CONVERTED"] } },
      include: preorderBookingInclude,
    }),
  ])
  const convertedUnits = bookings
    .filter((b) => b.status === "CONVERTED")
    .reduce((sum, b) => sum + b.quantity, 0)
  let unitsLeft = Math.max(0, arrival.units - convertedUnits)
  const rows = conversionOrder(
    bookings.filter((b) => b.status === "ACTIVE"),
  ).map((booking) => {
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
  /** Bookings to convert; each must be eligible. Omit for every eligible one. */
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
    const { item } = await lockPreorderItem(tx, {
      tenantId: input.tenantId,
      itemId: input.itemId,
      now,
    })
    const review = await reviewInTransaction(tx, input, now)
    const booking = await tx.preorderBooking.findFirstOrThrow({
      where: { id: input.bookingId, itemId: item.id },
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
    const row = review.bookings.find((b) => b.bookingId === booking.id)
    if (!row?.eligible)
      return {
        bookingId: booking.id,
        reference: booking.reference,
        outcome: "SKIPPED",
        orderId: null,
        orderNumber: null,
        appliedMinor: "0",
        message: row?.block ?? "NOT_ACTIVE",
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
  if (input.bookingIds && input.bookingIds.length > 200)
    throw new PreorderError("INVALID", "Convert up to 200 bookings at a time.")
  const review = await getPreorderConversionReview(db, input, now)
  const ids = input.bookingIds?.length
    ? input.bookingIds
    : review.bookings.filter((b) => b.eligible).map((b) => b.bookingId)
  const results: PreorderConversionResult[] = []
  for (const bookingId of ids) {
    const known = await db.preorderBooking.findFirst({
      where: { id: bookingId, tenantId: input.tenantId, itemId: input.itemId },
      select: { id: true, reference: true },
    })
    if (!known) throw new PreorderError("NOT_FOUND", "Booking not found.")
    try {
      results.push(await convertOne(db, { ...input, bookingId }, now))
    } catch (error) {
      if (!(error instanceof CatalogError || error instanceof PreorderError))
        throw error
      results.push({
        bookingId,
        reference: known.reference,
        outcome: "FAILED",
        orderId: null,
        orderNumber: null,
        appliedMinor: "0",
        message: error.message,
      })
    }
  }
  return {
    results,
    review: await getPreorderConversionReview(db, input, now),
  }
}
