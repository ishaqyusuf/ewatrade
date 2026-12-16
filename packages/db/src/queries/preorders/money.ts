import type {
  CommercialPaymentMethod,
  PreorderBookingStatus,
  PreorderItem,
  PreorderTransferReviewStatus,
  Prisma,
  PrismaClient,
} from "../../../generated/prisma/client"
import { ensureCustomerLedgerAccountInTransaction } from "../customer-ledger/accounts"
import { recordCustomerLedgerReceiptInTransaction } from "../customer-ledger/receipts"
import { refundCustomerLedgerCreditInTransaction } from "../customer-ledger/refunds"
import { ensureOrderCustomerInTransaction } from "../customers"
import { type FinanceActor, assertFinanceManager } from "../finance/access"
import { runInOwnTransaction } from "../own-transaction"
import { PreorderError } from "./errors"
import { effectivePreorderBookingStatus, lockPreorderItem } from "./quota"
import {
  type PreorderBookingWithMoney,
  type PreorderOrderFollow,
  preorderBookingInclude,
  preorderBookingMoney,
  preorderDateOnly,
  preorderVerifiedMinor,
  readPreorderOrders,
} from "./view"

const ZERO = BigInt(0)
const COMMAND = /^[A-Za-z0-9:_-]{8,100}$/

function invalid(message: string, field?: string): never {
  throw new PreorderError("INVALID", message, field)
}

function amountOf(value: string, label = "amount") {
  if (!/^\d{1,15}$/.test(value) || BigInt(value) <= ZERO)
    invalid(`Enter a valid ${label}.`, "amountMinor")
  return BigInt(value)
}

function commandId(value: string) {
  if (!COMMAND.test(value)) invalid("Retry with a fresh request.")
  return value
}

function cleanReference(value: string | null | undefined) {
  const reference = value?.trim() || null
  if (reference && reference.length > 160)
    invalid("Keep the reference under 160 characters.", "reference")
  return reference
}

export function projectPreorderBooking(
  booking: PreorderBookingWithMoney,
  item: Pick<PreorderItem, "paymentMode" | "shippingMode" | "graceDays">,
  now: Date,
  order: PreorderOrderFollow | null = null,
) {
  const money = preorderBookingMoney(booking, item, now)
  return {
    /** Present after conversion; money then lives on this Order. */
    order: order
      ? {
          ...order,
          totalMinor: String(order.totalMinor),
          paidMinor: String(order.paidMinor),
          balanceMinor: String(order.balanceMinor),
        }
      : null,
    id: booking.id,
    itemId: booking.itemId,
    reference: booking.reference,
    status: money.status,
    revision: booking.revision,
    customerName: booking.customerName,
    customerPhone: booking.customerPhone,
    customerEmail: booking.customerEmail,
    customerId: booking.customerId,
    quantity: booking.quantity,
    currencyCode: booking.currencyCode,
    unitPriceMinor: booking.unitPriceMinor.toString(),
    unitShippingMinor: booking.unitShippingMinor?.toString() ?? null,
    shippingDueDate: preorderDateOnly(booking.shippingDueAt),
    planId: booking.planId,
    planVersion: booking.plan.version,
    termsAcceptedAt: booking.termsAcceptedAt,
    holdExpiresAt: booking.holdExpiresAt,
    approvedAt: booking.approvedAt,
    activatedAt: booking.activatedAt,
    cancelledAt: booking.cancelledAt,
    cancelReason: booking.cancelReason,
    refundedAt: booking.refundedAt,
    orderId: booking.orderId,
    createdAt: booking.createdAt,
    money: {
      totalMinor: String(money.totalMinor),
      paidMinor: String(money.paidMinor),
      balanceMinor: String(money.balanceMinor),
      atBookingMinor: String(money.atBookingMinor),
      overdue: money.overdue,
      shippingPending: money.shippingPending,
      nextDue: money.nextDue
        ? { ...money.nextDue, amountMinor: String(money.nextDue.amountMinor) }
        : null,
      lines: money.lines.map((line) => ({
        ...line,
        amountMinor: String(line.amountMinor),
        paidMinor: String(line.paidMinor),
      })),
    },
    payments: booking.payments.map((p) => ({
      id: p.id,
      amountMinor: p.amountMinor.toString(),
      refundedMinor: p.refundedMinor.toString(),
      appliedMinor: p.appliedMinor.toString(),
      status: p.status,
      receivedAt: p.receivedAt,
      reference: p.reference,
      creditEntryId: p.creditEntryId,
      receiptId: p.receiptId,
    })),
  }
}

export type PreorderBookingView = ReturnType<typeof projectPreorderBooking>

async function loadBooking(
  tx: Prisma.TransactionClient,
  input: FinanceActor & { bookingId: string },
) {
  await assertFinanceManager(tx, input)
  const booking = await tx.preorderBooking.findFirst({
    where: { id: input.bookingId, tenantId: input.tenantId },
    select: { id: true, itemId: true },
  })
  if (!booking) throw new PreorderError("NOT_FOUND", "Booking not found.")
  return booking
}

/** Locks the booking's item, then reads the booking fresh. */
async function lockBooking(
  tx: Prisma.TransactionClient,
  input: FinanceActor & { bookingId: string },
  now: Date,
) {
  const ref = await loadBooking(tx, input)
  const locked = await lockPreorderItem(tx, {
    tenantId: input.tenantId,
    itemId: ref.itemId,
    now,
  })
  const booking = await tx.preorderBooking.findUniqueOrThrow({
    where: { id: ref.id },
    include: preorderBookingInclude,
  })
  return { ...locked, booking }
}

async function readBooking(
  tx: Prisma.TransactionClient,
  bookingId: string,
  now: Date,
) {
  const booking = await tx.preorderBooking.findUniqueOrThrow({
    where: { id: bookingId },
    include: { ...preorderBookingInclude, item: true },
  })
  const orders = await readPreorderOrders(
    tx,
    booking.tenantId,
    booking.orderId ? [booking.orderId] : [],
  )
  return projectPreorderBooking(
    booking,
    booking.item,
    now,
    booking.orderId ? (orders.get(booking.orderId) ?? null) : null,
  )
}

function assertRevision(
  booking: { revision: number },
  expectedRevision: number,
) {
  if (booking.revision !== expectedRevision)
    throw new PreorderError(
      "STALE",
      "This booking changed. Refresh to see the latest.",
    )
}

/** Bookings of one item with their money state, newest first. */
export function listPreorderBookings(
  db: PrismaClient,
  input: FinanceActor & {
    itemId: string
    status?: PreorderBookingStatus[]
    overdueOnly?: boolean
    cursor?: string
    limit?: number
  },
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    await assertFinanceManager(tx, input)
    const item = await tx.preorderItem.findFirst({
      where: { id: input.itemId, tenantId: input.tenantId },
    })
    if (!item) throw new PreorderError("NOT_FOUND", "Preorder item not found.")
    const limit = Math.min(Math.max(input.limit ?? 50, 1), 200)
    const scope = { tenantId: item.tenantId, itemId: item.id }
    let anchor = input.cursor
      ? await tx.preorderBooking.findFirst({
          where: { ...scope, id: input.cursor },
          select: { createdAt: true, id: true },
        })
      : null
    if (input.cursor && !anchor)
      throw new PreorderError(
        "INVALID",
        "This booking cursor is no longer valid. Refresh the list.",
      )
    const filters: Prisma.PreorderBookingWhereInput[] = []
    if (input.status?.length) {
      const statuses = input.status.filter((status) => status !== "HELD")
      const or: Prisma.PreorderBookingWhereInput[] = [
        { status: { in: statuses } },
      ]
      if (input.status.includes("EXPIRED"))
        or.push({ status: "HELD", holdExpiresAt: { lte: now } })
      if (input.status.includes("HELD"))
        or.push({
          status: "HELD",
          OR: [{ holdExpiresAt: null }, { holdExpiresAt: { gt: now } }],
        })
      filters.push({ OR: or })
    }
    // Overdue depends on the plan and verified payments. Scan in bounded
    // windows until the next matching row, even when the cursor changed status.
    if (input.overdueOnly)
      filters.push({
        status: { in: ["HELD", "AWAITING_PAYMENT", "ACTIVE", "CONVERTED"] },
      })
    const take = input.overdueOnly ? 200 : limit + 1
    const bookings: PreorderBookingView[] = []
    while (bookings.length <= limit) {
      const after: Prisma.PreorderBookingWhereInput = anchor
        ? {
            OR: [
              { createdAt: { lt: anchor.createdAt } },
              { createdAt: anchor.createdAt, id: { lt: anchor.id } },
            ],
          }
        : {}
      const rows = await tx.preorderBooking.findMany({
        where: { ...scope, AND: filters, ...after },
        include: preorderBookingInclude,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take,
      })
      const orders = await readPreorderOrders(
        tx,
        item.tenantId,
        rows.flatMap((row) => (row.orderId ? [row.orderId] : [])),
      )
      for (const row of rows) {
        const view = projectPreorderBooking(
          row,
          item,
          now,
          row.orderId ? (orders.get(row.orderId) ?? null) : null,
        )
        if (input.overdueOnly && !view.money.overdue) continue
        if (bookings.length === limit)
          return { bookings, nextCursor: bookings.at(-1)?.id ?? null }
        bookings.push(view)
      }
      const last = rows.at(-1)
      if (!last || rows.length < take) break
      anchor = { createdAt: last.createdAt, id: last.id }
    }
    return { bookings, nextCursor: null }
  })
}

export function getPreorderBooking(
  db: PrismaClient,
  input: FinanceActor & { bookingId: string },
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    await loadBooking(tx, input)
    return readBooking(tx, input.bookingId, now)
  })
}

/** Verify-then-pay: the merchant approves the booking; the buyer then pays. */
export function approvePreorderBooking(
  db: PrismaClient,
  input: FinanceActor & { bookingId: string; expectedRevision: number },
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    const { booking } = await lockBooking(tx, input, now)
    assertRevision(booking, input.expectedRevision)
    if (booking.status !== "AWAITING_APPROVAL")
      throw new PreorderError(
        "CONFLICT",
        "Only a booking awaiting approval can be approved.",
      )
    await tx.preorderBooking.update({
      where: { id: booking.id },
      data: {
        status: "AWAITING_PAYMENT",
        approvedAt: now,
        revision: { increment: 1 },
      },
    })
    return readBooking(tx, booking.id, now)
  })
}

export type RecordPreorderTransferInput = FinanceActor & {
  bookingId: string
  clientCommandId: string
  amountMinor: string
  receivedAt: Date
  moneyAccountId: string
  reference?: string | null
  /** The merchant checked a possible duplicate and confirms it is a new transfer. */
  confirmDuplicate?: boolean
}

export type RecordPreorderTransferResult =
  | {
      outcome: "RECORDED"
      paymentId: string
      replayed: boolean
      booking: PreorderBookingView
    }
  | { outcome: "REVIEW"; reviewId: string; replayed: boolean }
  /** Possible duplicate; nothing saved. Retry with confirmDuplicate to record. */
  | { outcome: "DUPLICATE"; message: string }

async function previousTransfer(
  tx: Prisma.TransactionClient,
  input: RecordPreorderTransferInput,
  now: Date,
): Promise<RecordPreorderTransferResult | null> {
  const [payment, review] = await Promise.all([
    tx.preorderPayment.findUnique({
      where: {
        tenantId_clientCommandId: {
          tenantId: input.tenantId,
          clientCommandId: input.clientCommandId,
        },
      },
    }),
    tx.preorderTransferReview.findUnique({
      where: {
        tenantId_clientCommandId: {
          tenantId: input.tenantId,
          clientCommandId: input.clientCommandId,
        },
      },
    }),
  ])
  if (payment) {
    if (
      payment.bookingId !== input.bookingId ||
      payment.amountMinor !== BigInt(input.amountMinor)
    )
      throw new PreorderError(
        "REPLAY_MISMATCH",
        "This transfer was already recorded with different details.",
      )
    return {
      outcome: "RECORDED",
      paymentId: payment.id,
      replayed: true,
      booking: await readBooking(tx, payment.bookingId, now),
    }
  }
  if (review) {
    if (
      review.bookingId !== input.bookingId ||
      review.amountMinor !== BigInt(input.amountMinor)
    )
      throw new PreorderError(
        "REPLAY_MISMATCH",
        "This transfer was already recorded with different details.",
      )
    return { outcome: "REVIEW", reviewId: review.id, replayed: true }
  }
  return null
}

async function duplicateMessage(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string
    bookingId: string
    amount: bigint
    receivedAt: Date
    reference: string | null
    confirmDuplicate?: boolean
  },
) {
  if (input.confirmDuplicate) return null
  if (input.reference) {
    const same = await tx.preorderPayment.findFirst({
      where: {
        tenantId: input.tenantId,
        reference: { equals: input.reference, mode: "insensitive" },
      },
      select: { id: true },
    })
    return same
      ? "A transfer with this reference is already recorded. Check it isn't the same one."
      : null
  }
  const day = preorderDateOnly(input.receivedAt) as string
  const start = new Date(`${day}T00:00:00.000Z`)
  const end = new Date(start.getTime() + 86_400_000)
  const same = await tx.preorderPayment.findFirst({
    where: {
      bookingId: input.bookingId,
      amountMinor: input.amount,
      receivedAt: { gte: start, lt: end },
    },
    select: { id: true },
  })
  return same
    ? "The same amount on the same day is already recorded for this booking. Check it isn't the same transfer."
    : null
}

/**
 * Posts one verified transfer as a Customer Ledger advance restricted to this
 * booking. Caller holds the item lock and has checked the booking can take it.
 */
async function postRestrictedPayment(
  tx: Prisma.TransactionClient,
  input: FinanceActor & {
    booking: PreorderBookingWithMoney
    item: PreorderItem
    clientCommandId: string
    amount: bigint
    receivedAt: Date
    moneyAccountId: string
    reference: string | null
  },
  now: Date,
) {
  const { booking, item } = input
  const customer = booking.customerId
    ? { id: booking.customerId }
    : await ensureOrderCustomerInTransaction(tx, {
        tenantId: input.tenantId,
        name: booking.customerName,
        phone: booking.customerPhone,
        email: booking.customerEmail ?? undefined,
      })
  if (!customer) throw new PreorderError("CONFLICT", "Customer is missing.")
  const account = await ensureCustomerLedgerAccountInTransaction(tx, {
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    customerId: customer.id,
    currencyCode: booking.currencyCode,
  })
  const receipt = await recordCustomerLedgerReceiptInTransaction(tx, {
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    bookId: item.bookId,
    accountId: account.id,
    moneyAccountId: input.moneyAccountId,
    clientCommandId: `preorder:${input.clientCommandId}`,
    amountMinor: input.amount.toString(),
    method: "BANK_TRANSFER",
    reference: input.reference ?? undefined,
    description: `Preorder ${booking.reference} payment`,
    storeId: booking.storeId,
    effectiveAt: input.receivedAt,
  })
  const ledger = await tx.customerLedgerReceipt.findUniqueOrThrow({
    where: { id: receipt.id },
    select: { entryId: true },
  })
  const payment = await tx.preorderPayment.create({
    data: {
      tenantId: input.tenantId,
      bookingId: booking.id,
      bookId: item.bookId,
      ledgerAccountId: account.id,
      creditEntryId: ledger.entryId,
      receiptId: receipt.id,
      amountMinor: input.amount,
      receivedAt: input.receivedAt,
      reference: input.reference,
      clientCommandId: input.clientCommandId,
      actorUserId: input.actorUserId,
    },
  })
  // Money received keeps the place; the deposit (at-booking lines) activates it.
  const paid = preorderVerifiedMinor(booking.payments) + input.amount
  const money = preorderBookingMoney(booking, item, now)
  const activates =
    paid >= BigInt(money.atBookingMinor) &&
    ["HELD", "AWAITING_PAYMENT", "EXPIRED"].includes(money.status)
  await tx.preorderBooking.update({
    where: { id: booking.id },
    data: {
      customerId: customer.id,
      holdExpiresAt: null,
      ...(activates
        ? { status: "ACTIVE", activatedAt: booking.activatedAt ?? now }
        : money.status === "HELD" || money.status === "EXPIRED"
          ? { status: "AWAITING_PAYMENT" }
          : {}),
      revision: { increment: 1 },
    },
  })
  return payment
}

function assertBalanceCovers(
  booking: PreorderBookingWithMoney,
  item: PreorderItem,
  amount: bigint,
  now: Date,
) {
  const money = preorderBookingMoney(booking, item, now)
  if (amount > BigInt(money.balanceMinor))
    invalid(
      money.balanceMinor === 0
        ? "This booking is fully paid."
        : "This is more than the booking's balance.",
      "amountMinor",
    )
}

/**
 * Records a verified bank transfer for a booking. A transfer for a booking whose
 * hold lapsed or that was cancelled goes to the review list instead.
 */
export function recordPreorderTransfer(
  db: PrismaClient,
  input: RecordPreorderTransferInput,
  now = new Date(),
): Promise<RecordPreorderTransferResult> {
  commandId(input.clientCommandId)
  const amount = amountOf(input.amountMinor)
  const reference = cleanReference(input.reference)
  const receivedAt = new Date(input.receivedAt)
  if (
    Number.isNaN(receivedAt.getTime()) ||
    receivedAt.getTime() > now.getTime() + 60_000
  )
    invalid("Enter the date the transfer arrived.", "receivedAt")
  return runInOwnTransaction(db, async (tx) => {
    await loadBooking(tx, input)
    const previous = await previousTransfer(tx, input, now)
    if (previous) return previous
    const { item, booking } = await lockBooking(tx, input, now)
    const status = effectivePreorderBookingStatus(booking, now)
    if (status === "EXPIRED" || status === "CANCELLED") {
      const review = await tx.preorderTransferReview.create({
        data: {
          tenantId: input.tenantId,
          storeId: booking.storeId,
          itemId: item.id,
          bookingId: booking.id,
          reason: "LATE",
          amountMinor: amount,
          receivedAt,
          payerName: booking.customerName,
          reference,
          clientCommandId: input.clientCommandId,
          actorUserId: input.actorUserId,
        },
      })
      return { outcome: "REVIEW", reviewId: review.id, replayed: false }
    }
    if (status === "AWAITING_APPROVAL")
      throw new PreorderError(
        "CONFLICT",
        "Approve this booking before recording its payment.",
      )
    if (!["HELD", "AWAITING_PAYMENT", "ACTIVE"].includes(status))
      throw new PreorderError(
        "CONFLICT",
        "This booking can't take payments now.",
      )
    assertBalanceCovers(booking, item, amount, now)
    const duplicate = await duplicateMessage(tx, {
      tenantId: input.tenantId,
      bookingId: booking.id,
      amount,
      receivedAt,
      reference,
      confirmDuplicate: input.confirmDuplicate,
    })
    if (duplicate) return { outcome: "DUPLICATE", message: duplicate }
    const payment = await postRestrictedPayment(
      tx,
      {
        ...input,
        booking,
        item,
        amount,
        receivedAt,
        reference,
      },
      now,
    )
    return {
      outcome: "RECORDED",
      paymentId: payment.id,
      replayed: false,
      booking: await readBooking(tx, booking.id, now),
    }
  })
}

/** Adds a transfer that matches no booking to the review list. Nothing is posted. */
export function addPreorderTransferReview(
  db: PrismaClient,
  input: FinanceActor & {
    storeId: string
    clientCommandId: string
    itemId?: string | null
    amountMinor: string
    receivedAt: Date
    payerName?: string | null
    reference?: string | null
    note?: string | null
  },
) {
  commandId(input.clientCommandId)
  const amount = amountOf(input.amountMinor)
  return runInOwnTransaction(db, async (tx) => {
    await assertFinanceManager(tx, input)
    const previous = await tx.preorderTransferReview.findUnique({
      where: {
        tenantId_clientCommandId: {
          tenantId: input.tenantId,
          clientCommandId: input.clientCommandId,
        },
      },
    })
    if (previous) return previous
    const store = await tx.store.findFirst({
      where: { id: input.storeId, tenantId: input.tenantId },
      select: { id: true },
    })
    if (!store) throw new PreorderError("NOT_FOUND", "Store not found.")
    if (input.itemId) {
      const item = await tx.preorderItem.findFirst({
        where: {
          id: input.itemId,
          tenantId: input.tenantId,
          storeId: store.id,
        },
        select: { id: true },
      })
      if (!item)
        throw new PreorderError("NOT_FOUND", "Preorder item not found.")
    }
    const payerName = input.payerName?.trim().slice(0, 160) || null
    const note = input.note?.trim().slice(0, 400) || null
    return tx.preorderTransferReview.create({
      data: {
        tenantId: input.tenantId,
        storeId: store.id,
        itemId: input.itemId ?? null,
        reason: "UNMATCHED",
        amountMinor: amount,
        receivedAt: new Date(input.receivedAt),
        payerName,
        reference: cleanReference(input.reference),
        note,
        clientCommandId: input.clientCommandId,
        actorUserId: input.actorUserId,
      },
    })
  })
}

export function listPreorderTransferReviews(
  db: PrismaClient,
  input: FinanceActor & {
    storeId?: string
    itemId?: string
    status?: PreorderTransferReviewStatus[]
  },
) {
  return runInOwnTransaction(db, async (tx) => {
    await assertFinanceManager(tx, input)
    const reviews = await tx.preorderTransferReview.findMany({
      where: {
        tenantId: input.tenantId,
        ...(input.storeId ? { storeId: input.storeId } : {}),
        ...(input.itemId ? { itemId: input.itemId } : {}),
        status: { in: input.status?.length ? input.status : ["OPEN"] },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    })
    return {
      reviews: reviews.map((r) => ({
        ...r,
        amountMinor: r.amountMinor.toString(),
      })),
    }
  })
}

/**
 * Assigns a reviewed transfer to a booking and records it there. A lapsed
 * booking is revived only if its units still fit under the maximum.
 */
export function assignPreorderTransferReview(
  db: PrismaClient,
  input: FinanceActor & {
    reviewId: string
    bookingId: string
    moneyAccountId: string
    clientCommandId: string
    confirmDuplicate?: boolean
  },
  now = new Date(),
) {
  commandId(input.clientCommandId)
  return runInOwnTransaction(db, async (tx) => {
    await loadBooking(tx, input)
    const replay = await tx.preorderPayment.findUnique({
      where: {
        tenantId_clientCommandId: {
          tenantId: input.tenantId,
          clientCommandId: input.clientCommandId,
        },
      },
    })
    if (replay)
      return {
        outcome: "RECORDED" as const,
        paymentId: replay.id,
        replayed: true,
        booking: await readBooking(tx, replay.bookingId, now),
      }
    const { item, booking, counts } = await lockBooking(tx, input, now)
    const review = await tx.preorderTransferReview.findFirst({
      where: { id: input.reviewId, tenantId: input.tenantId },
    })
    if (!review) throw new PreorderError("NOT_FOUND", "Review entry not found.")
    if (review.status !== "OPEN")
      throw new PreorderError("CONFLICT", "This transfer was already resolved.")
    if (review.storeId !== booking.storeId)
      throw new PreorderError("NOT_FOUND", "Booking not found.")
    const status = effectivePreorderBookingStatus(booking, now)
    if (status === "EXPIRED") {
      if (
        item.maxUnits !== null &&
        counts.placedUnits + booking.quantity > item.maxUnits
      )
        throw new PreorderError(
          "FULLY_BOOKED",
          "The places this booking held are taken. Refund the transfer instead.",
        )
    } else if (!["HELD", "AWAITING_PAYMENT", "ACTIVE"].includes(status))
      throw new PreorderError(
        "CONFLICT",
        "This booking can't take payments now.",
      )
    assertBalanceCovers(booking, item, review.amountMinor, now)
    const duplicate = await duplicateMessage(tx, {
      tenantId: input.tenantId,
      bookingId: booking.id,
      amount: review.amountMinor,
      receivedAt: review.receivedAt,
      reference: review.reference,
      confirmDuplicate: input.confirmDuplicate,
    })
    if (duplicate) return { outcome: "DUPLICATE" as const, message: duplicate }
    const payment = await postRestrictedPayment(
      tx,
      {
        ...input,
        booking: { ...booking, status },
        item,
        amount: review.amountMinor,
        receivedAt: review.receivedAt,
        reference: review.reference,
      },
      now,
    )
    const resolved = await tx.preorderTransferReview.updateMany({
      where: { id: review.id, status: "OPEN" },
      data: {
        status: "ASSIGNED",
        bookingId: booking.id,
        itemId: item.id,
        paymentId: payment.id,
        resolvedAt: now,
      },
    })
    if (resolved.count !== 1)
      throw new PreorderError("CONFLICT", "This transfer was already resolved.")
    return {
      outcome: "RECORDED" as const,
      paymentId: payment.id,
      replayed: false,
      booking: await readBooking(tx, booking.id, now),
    }
  })
}

export function dismissPreorderTransferReview(
  db: PrismaClient,
  input: FinanceActor & { reviewId: string; note: string },
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    await assertFinanceManager(tx, input)
    const note = input.note.trim().slice(0, 400)
    if (!note) invalid("Say why this transfer is dismissed.", "note")
    const updated = await tx.preorderTransferReview.updateMany({
      where: { id: input.reviewId, tenantId: input.tenantId, status: "OPEN" },
      data: { status: "DISMISSED", note, resolvedAt: now },
    })
    if (updated.count !== 1)
      throw new PreorderError("CONFLICT", "This transfer was already resolved.")
    return { id: input.reviewId, status: "DISMISSED" as const }
  })
}

/**
 * Merchant cancels a booking (including declining one awaiting approval).
 * With verified money it moves to Refund pending.
 */
export function cancelPreorderBooking(
  db: PrismaClient,
  input: FinanceActor & {
    bookingId: string
    expectedRevision: number
    reason: string
  },
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    const { booking } = await lockBooking(tx, input, now)
    assertRevision(booking, input.expectedRevision)
    const reason = input.reason.trim().slice(0, 400)
    if (!reason) invalid("Say why the booking is cancelled.", "reason")
    const status = effectivePreorderBookingStatus(booking, now)
    if (
      ![
        "HELD",
        "AWAITING_APPROVAL",
        "AWAITING_PAYMENT",
        "ACTIVE",
        "EXPIRED",
      ].includes(status)
    )
      throw new PreorderError("CONFLICT", "This booking can't be cancelled.")
    const hasMoney = preorderVerifiedMinor(booking.payments) > ZERO
    await tx.preorderBooking.update({
      where: { id: booking.id },
      data: {
        status: hasMoney ? "REFUND_PENDING" : "CANCELLED",
        cancelledAt: now,
        cancelReason: reason,
        cancelledBy: "MERCHANT",
        holdExpiresAt: null,
        revision: { increment: 1 },
      },
    })
    return readBooking(tx, booking.id, now)
  })
}

/**
 * Records the merchant's bank refund of every restricted advance on a booking
 * in Refund pending. The restriction is lifted and the held credit returned in
 * the same transaction, so the money can't be used anywhere else in between.
 */
export function recordPreorderRefund(
  db: PrismaClient,
  input: FinanceActor & {
    bookingId: string
    clientCommandId: string
    moneyAccountId: string
    method?: CommercialPaymentMethod
    reference?: string | null
    effectiveAt: Date
    reason?: string
  },
  now = new Date(),
) {
  commandId(input.clientCommandId)
  return runInOwnTransaction(db, async (tx) => {
    const { booking } = await lockBooking(tx, input, now)
    if (booking.status === "REFUNDED") return readBooking(tx, booking.id, now)
    if (booking.status !== "REFUND_PENDING")
      throw new PreorderError(
        "CONFLICT",
        "Cancel the booking before recording its refund.",
      )
    const reference = cleanReference(input.reference)
    const reason =
      input.reason?.trim().slice(0, 300) ||
      `Preorder ${booking.reference} cancelled`
    for (const payment of booking.payments) {
      const remaining =
        payment.amountMinor - payment.appliedMinor - payment.refundedMinor
      if (payment.status !== "RESTRICTED" || remaining <= ZERO) continue
      await tx.preorderPayment.update({
        where: { id: payment.id },
        data: {
          status: "REFUNDED",
          refundedMinor: payment.refundedMinor + remaining,
        },
      })
      const account = await tx.customerLedgerAccount.findUniqueOrThrow({
        where: { id: payment.ledgerAccountId },
        select: { revision: true },
      })
      await refundCustomerLedgerCreditInTransaction(tx, {
        tenantId: input.tenantId,
        actorUserId: input.actorUserId,
        bookId: payment.bookId,
        accountId: payment.ledgerAccountId,
        clientCommandId: `preorder-refund:${input.clientCommandId}:${payment.id}`,
        expectedRevision: account.revision.toString(),
        creditEntryId: payment.creditEntryId,
        amountMinor: remaining.toString(),
        moneyAccountId: input.moneyAccountId,
        method: input.method ?? "BANK_TRANSFER",
        reference: reference ?? undefined,
        reason,
        effectiveAt: new Date(input.effectiveAt),
      })
    }
    await tx.preorderBooking.update({
      where: { id: booking.id },
      data: {
        status: "REFUNDED",
        refundedAt: now,
        revision: { increment: 1 },
      },
    })
    return readBooking(tx, booking.id, now)
  })
}
