import {
  PreorderPlanError,
  type PreorderPlanInput,
  normalizePreorderPlan,
} from "@ewatrade/storefront-contracts/preorders"
import type {
  PreorderItem,
  PreorderPaymentMode,
  PreorderShipmentStage,
  PreorderShippingMode,
  Prisma,
  PrismaClient,
} from "../../../generated/prisma/client"
import { type FinanceActor, assertFinanceManager } from "../finance/access"
import { readFinanceShipmentInTransaction } from "../finance/shipments"
import { runInOwnTransaction } from "../own-transaction"
import { PreorderError } from "./errors"
import { type PreorderMarkupKind, suggestPreorderUnitShipping } from "./pricing"
import {
  type PreorderItemCounts,
  lockPreorderItem,
  preorderQuotaView,
  readPreorderItemCounts,
} from "./quota"
import {
  preorderBookingInclude,
  preorderBookingMoney,
  preorderDateFromString,
  preorderDateOnly,
  preorderPlanOf,
  preorderToday,
} from "./view"

const TERMS_MAX = 4000
const CLOSED_SHIPMENT = ["RECEIVED", "CLOSED_SHORT", "CANCELLED"]
const LIVE_BOOKING = ["HELD", "AWAITING_APPROVAL", "AWAITING_PAYMENT", "ACTIVE"]

export type PreorderItemConfig = {
  minUnits?: number | null
  maxUnits?: number | null
  commitDeadline: Date
  paymentMode: PreorderPaymentMode
  holdHours?: number
  lowPlacesThreshold?: number | null
  graceDays?: number
  unitPriceMinor: string
  shippingMode: PreorderShippingMode
  unitShippingMinor?: string | null
  /** `YYYY-MM-DD`; only for shipping set later (optional until it is set). */
  shippingDueDate?: string | null
  shippingCalculator?: {
    basis: "MIN" | "MAX" | "PLANNED"
    plannedUnits?: number | null
    markupKind: PreorderMarkupKind
    markupValue: string
    fxBufferPercent: string
  } | null
  termsText: string
  bankAccountId?: string | null
  plan: PreorderPlanInput
}

function invalid(message: string, field?: string): never {
  throw new PreorderError("INVALID", message, field)
}

function positiveInt(value: number | null | undefined, label: string) {
  if (value === null || value === undefined) return null
  if (!Number.isInteger(value) || value < 1 || value > 1_000_000)
    invalid(`Enter a whole ${label} of at least 1.`)
  return value
}

function minorOf(value: string | null | undefined, label: string) {
  if (value === null || value === undefined || value === "") return null
  if (!/^\d{1,15}$/.test(value)) invalid(`Enter a valid ${label}.`)
  return BigInt(value)
}

function normalizePlan(
  plan: PreorderPlanInput,
  unitPriceMinor: bigint,
  now: Date,
) {
  try {
    return normalizePreorderPlan(plan, {
      unitPriceMinor: Number(unitPriceMinor),
      today: preorderToday(now),
    })
  } catch (error) {
    if (error instanceof PreorderPlanError) invalid(error.message, "plan")
    throw error
  }
}

function normalizeConfig(config: PreorderItemConfig, now: Date) {
  const minUnits = positiveInt(config.minUnits, "minimum")
  const maxUnits = positiveInt(config.maxUnits, "maximum")
  if (minUnits !== null && maxUnits !== null && minUnits > maxUnits)
    invalid("The minimum can't be more than the maximum.", "minUnits")
  const deadline = new Date(config.commitDeadline)
  if (Number.isNaN(deadline.getTime()))
    invalid("Enter the booking deadline.", "commitDeadline")
  const holdHours = config.holdHours ?? 24
  if (!Number.isInteger(holdHours) || holdHours < 1 || holdHours > 168)
    invalid("Hold places for 1 to 168 hours.", "holdHours")
  const graceDays = config.graceDays ?? 3
  if (!Number.isInteger(graceDays) || graceDays < 0 || graceDays > 60)
    invalid("Grace days must be 0 to 60.", "graceDays")
  const low = config.lowPlacesThreshold ?? null
  if (low !== null && (!Number.isInteger(low) || low < 1))
    invalid("Enter a whole low-places number of at least 1.")
  const unitPriceMinor = minorOf(config.unitPriceMinor, "unit price")
  if (!unitPriceMinor || unitPriceMinor <= BigInt(0))
    invalid("Enter the unit price.", "unitPriceMinor")
  const unitShippingMinor = minorOf(config.unitShippingMinor, "unit shipping")
  if (config.shippingMode === "FIXED" && unitShippingMinor === null)
    invalid(
      "Enter the unit shipping price, or choose Set later.",
      "unitShippingMinor",
    )
  if (config.shippingMode === "LATER" && unitShippingMinor !== null)
    invalid("Shipping set later has no price yet.", "unitShippingMinor")
  const termsText = config.termsText.trim()
  if (!termsText || termsText.length > TERMS_MAX)
    invalid("Enter the booking terms.", "termsText")
  const plan = normalizePlan(config.plan, unitPriceMinor, now)
  return {
    minUnits,
    maxUnits,
    commitDeadline: deadline,
    paymentMode: config.paymentMode,
    holdHours,
    graceDays,
    lowPlacesThreshold: low,
    unitPriceMinor,
    shippingMode: config.shippingMode,
    unitShippingMinor,
    shippingDueAt:
      config.shippingMode === "LATER" && config.shippingDueDate
        ? preorderDateFromString(config.shippingDueDate)
        : null,
    shippingCalculator: config.shippingCalculator ?? undefined,
    termsText,
    bankAccountId: config.bankAccountId ?? null,
    plan,
  }
}

async function assertBankAccount(
  tx: Prisma.TransactionClient,
  bookId: string,
  bankAccountId: string | null,
) {
  if (!bankAccountId) return
  const account = await tx.financeAccount.findFirst({
    where: {
      id: bankAccountId,
      bookId,
      kind: "ASSET",
      purpose: "BANK",
      archivedAt: null,
    },
    select: { bankAccountNumber: true },
  })
  if (!account)
    throw new PreorderError(
      "NOT_FOUND",
      "Choose a bank account from this book.",
      "bankAccountId",
    )
  if (!account.bankAccountNumber)
    invalid(
      "Add the account number to this bank account first.",
      "bankAccountId",
    )
}

function samePlan(
  a: ReturnType<typeof preorderPlanOf>,
  b: ReturnType<typeof preorderPlanOf>,
) {
  return JSON.stringify(a) === JSON.stringify(b)
}

async function savePlanVersion(
  tx: Prisma.TransactionClient,
  input: FinanceActor & { itemId: string },
  plan: ReturnType<typeof preorderPlanOf>,
) {
  const last = await tx.preorderPaymentPlan.findFirst({
    where: { itemId: input.itemId },
    orderBy: { version: "desc" },
    select: { version: true },
  })
  return tx.preorderPaymentPlan.create({
    data: {
      tenantId: input.tenantId,
      itemId: input.itemId,
      version: (last?.version ?? 0) + 1,
      kind: plan.kind,
      valueMode: plan.valueMode,
      rows: plan.rows as unknown as Prisma.InputJsonValue,
      actorUserId: input.actorUserId,
    },
  })
}

async function loadItem(
  tx: Prisma.TransactionClient,
  input: FinanceActor & { itemId: string },
) {
  await assertFinanceManager(tx, input)
  const item = await tx.preorderItem.findFirst({
    where: { id: input.itemId, tenantId: input.tenantId },
  })
  if (!item) throw new PreorderError("NOT_FOUND", "Preorder item not found.")
  return item
}

function assertRevision(item: PreorderItem, expectedRevision: number) {
  if (item.revision !== expectedRevision)
    throw new PreorderError(
      "STALE",
      "This preorder changed. Refresh to see the latest.",
    )
}

/** Suggested unit shipping from the shipment line's naira freight. */
export function getPreorderShippingSuggestion(
  db: PrismaClient,
  input: FinanceActor & {
    bookId: string
    shipmentId: string
    shipmentLineId: string
    minUnits?: number | null
    maxUnits?: number | null
    plannedUnits?: number | null
    markupKind: PreorderMarkupKind
    markupValue: string
    fxBufferPercent: string
  },
) {
  return runInOwnTransaction(db, async (tx) => {
    const shipment = await readFinanceShipmentInTransaction(tx, input)
    const line = shipment.lines.find((l) => l.id === input.shipmentLineId)
    if (!line) throw new PreorderError("NOT_FOUND", "Shipment line not found.")
    return {
      bookCurrencyCode: shipment.bookCurrencyCode,
      freightAmount: shipment.freightAmount,
      freightCurrencyCode: shipment.freightCurrencyCode,
      foreignFreight:
        shipment.freightCurrencyCode !== shipment.bookCurrencyCode,
      ...suggestPreorderUnitShipping({
        lineFreightMinor: BigInt(line.freightMinor),
        minUnits: input.minUnits ?? null,
        maxUnits: input.maxUnits ?? null,
        plannedUnits: input.plannedUnits ?? null,
        markupKind: input.markupKind,
        markupValue: input.markupValue,
        fxBufferPercent: input.fxBufferPercent,
      }),
    }
  })
}

export type CreatePreorderItemInput = FinanceActor & {
  bookId: string
  shipmentId: string
  shipmentLineId: string
  offeringId: string
} & PreorderItemConfig

/** Offers one shipment line for preorder. Starts as a draft. */
export function createPreorderItem(
  db: PrismaClient,
  input: CreatePreorderItemInput,
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    const config = normalizeConfig(input, now)
    const shipment = await readFinanceShipmentInTransaction(tx, input)
    if (CLOSED_SHIPMENT.includes(shipment.status))
      throw new PreorderError(
        "CONFLICT",
        "This shipment is closed; preorders can't be added.",
      )
    const line = shipment.lines.find((l) => l.id === input.shipmentLineId)
    if (!line) throw new PreorderError("NOT_FOUND", "Shipment line not found.")
    const offering = await tx.sellableOffering.findFirst({
      where: {
        id: input.offeringId,
        tenantId: input.tenantId,
        kind: "PRODUCT_UNIT",
        archivedAt: null,
      },
      select: { id: true, catalogItemId: true, variantId: true },
    })
    if (!offering)
      throw new PreorderError(
        "NOT_FOUND",
        "Choose a product option from this business.",
        "offeringId",
      )
    if (line.balanceSourceId) {
      const source = await tx.stockBalanceSource.findFirst({
        where: { id: line.balanceSourceId, tenantId: input.tenantId },
        select: { variantId: true },
      })
      if (source?.variantId !== offering.variantId)
        invalid(
          "Choose the product option that this shipment line brings in.",
          "offeringId",
        )
    }
    await assertBankAccount(tx, shipment.bookId, config.bankAccountId)
    const existing = await tx.preorderItem.findUnique({
      where: { shipmentLineId: line.id },
      select: { id: true },
    })
    if (existing)
      throw new PreorderError(
        "CONFLICT",
        "This shipment line is already offered for preorder.",
      )
    const { plan, ...data } = config
    const item = await tx.preorderItem.create({
      data: {
        ...data,
        tenantId: input.tenantId,
        storeId: shipment.storeId,
        bookId: shipment.bookId,
        shipmentId: shipment.id,
        shipmentLineId: line.id,
        catalogItemId: offering.catalogItemId,
        offeringId: offering.id,
        currencyCode: shipment.bookCurrencyCode,
        actorUserId: input.actorUserId,
      },
    })
    const saved = await savePlanVersion(tx, { ...input, itemId: item.id }, plan)
    await tx.preorderItem.update({
      where: { id: item.id },
      data: { currentPlanId: saved.id },
    })
    return readPreorderItemInTransaction(tx, { ...input, itemId: item.id }, now)
  })
}

export type UpdatePreorderItemInput = FinanceActor & {
  itemId: string
  expectedRevision: number
} & PreorderItemConfig

/**
 * Replaces the item's settings. Existing bookings keep their snapshots; a
 * changed plan is saved as a new version used by later bookings only.
 */
export function updatePreorderItem(
  db: PrismaClient,
  input: UpdatePreorderItemInput,
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    await loadItem(tx, input)
    const { item, counts } = await lockPreorderItem(tx, { ...input, now })
    assertRevision(item, input.expectedRevision)
    if (item.status === "CANCELLED")
      throw new PreorderError("CONFLICT", "This preorder was cancelled.")
    const config = normalizeConfig(input, now)
    if (config.maxUnits !== null && config.maxUnits < counts.placedUnits)
      invalid(
        `${counts.placedUnits} units are already booked; the maximum can't be lower.`,
        "maxUnits",
      )
    if (
      item.shippingMode === "LATER" &&
      item.unitShippingMinor !== null &&
      config.shippingMode === "LATER"
    ) {
      // Shipping already set later stays set; change it with setPreorderShipping.
      config.unitShippingMinor = item.unitShippingMinor
      config.shippingDueAt = item.shippingDueAt
    }
    await assertBankAccount(tx, item.bookId, config.bankAccountId)
    const { plan, ...data } = config
    const current = item.currentPlanId
      ? await tx.preorderPaymentPlan.findUnique({
          where: { id: item.currentPlanId },
        })
      : null
    let currentPlanId = item.currentPlanId
    if (!current || !samePlan(preorderPlanOf(current), plan))
      currentPlanId = (await savePlanVersion(tx, input, plan)).id
    await tx.preorderItem.update({
      where: { id: item.id },
      data: { ...data, currentPlanId, revision: { increment: 1 } },
    })
    return readPreorderItemInTransaction(tx, input, now)
  })
}

type ItemCommand = FinanceActor & { itemId: string; expectedRevision: number }

/** Opens bookings (from draft or closed). */
export function openPreorderItem(
  db: PrismaClient,
  input: ItemCommand,
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    await loadItem(tx, input)
    const { item } = await lockPreorderItem(tx, { ...input, now })
    assertRevision(item, input.expectedRevision)
    if (item.status !== "DRAFT" && item.status !== "CLOSED")
      throw new PreorderError("CONFLICT", "This preorder can't be opened.")
    if (item.commitDeadline.getTime() <= now.getTime())
      invalid("Move the booking deadline later first.", "commitDeadline")
    await tx.preorderItem.update({
      where: { id: item.id },
      data: {
        status: "OPEN",
        openedAt: item.openedAt ?? now,
        closedAt: null,
        closeReason: null,
        revision: { increment: 1 },
      },
    })
    return readPreorderItemInTransaction(tx, input, now)
  })
}

/** Stops new bookings; existing bookings continue. */
export function closePreorderItem(
  db: PrismaClient,
  input: ItemCommand & { reason?: string },
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    await loadItem(tx, input)
    const { item } = await lockPreorderItem(tx, { ...input, now })
    assertRevision(item, input.expectedRevision)
    if (item.status !== "OPEN")
      throw new PreorderError(
        "CONFLICT",
        "Only an open preorder can be closed.",
      )
    await tx.preorderItem.update({
      where: { id: item.id },
      data: {
        status: "CLOSED",
        closedAt: now,
        closeReason: input.reason?.trim().slice(0, 400) || null,
        revision: { increment: 1 },
      },
    })
    return readPreorderItemInTransaction(tx, input, now)
  })
}

/**
 * Cancels the preorder. Bookings without verified money are cancelled; those
 * with money move to Refund pending for the merchant to record refunds.
 */
export function cancelPreorderItem(
  db: PrismaClient,
  input: ItemCommand & { reason: string },
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    await loadItem(tx, input)
    const { item } = await lockPreorderItem(tx, { ...input, now })
    assertRevision(item, input.expectedRevision)
    if (item.status === "CANCELLED")
      throw new PreorderError("CONFLICT", "This preorder is already cancelled.")
    const reason = input.reason.trim().slice(0, 400)
    if (!reason) invalid("Say why the preorder is cancelled.", "reason")
    const bookings = await tx.preorderBooking.findMany({
      where: { itemId: item.id, status: { in: [...LIVE_BOOKING] as never } },
      select: { id: true, payments: { select: { id: true }, take: 1 } },
    })
    const paid = bookings.filter((b) => b.payments.length).map((b) => b.id)
    const unpaid = bookings.filter((b) => !b.payments.length).map((b) => b.id)
    const common = {
      cancelledAt: now,
      cancelReason: reason,
      cancelledBy: "MERCHANT",
      holdExpiresAt: null,
      revision: { increment: 1 },
    }
    if (unpaid.length)
      await tx.preorderBooking.updateMany({
        where: { id: { in: unpaid } },
        data: { ...common, status: "CANCELLED" },
      })
    if (paid.length)
      await tx.preorderBooking.updateMany({
        where: { id: { in: paid } },
        data: { ...common, status: "REFUND_PENDING" },
      })
    await tx.preorderItem.update({
      where: { id: item.id },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        closeReason: reason,
        revision: { increment: 1 },
      },
    })
    return readPreorderItemInTransaction(tx, input, now)
  })
}

/**
 * Sets shipping that was left for later. Every live booking without shipping
 * gets a shipping due line (unit × qty) on the chosen date; later bookings
 * snapshot it at booking.
 */
export function setPreorderShipping(
  db: PrismaClient,
  input: ItemCommand & { unitShippingMinor: string; dueDate: string },
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    await loadItem(tx, input)
    const { item } = await lockPreorderItem(tx, { ...input, now })
    assertRevision(item, input.expectedRevision)
    if (item.shippingMode !== "LATER")
      throw new PreorderError("CONFLICT", "Shipping for this item is fixed.")
    if (item.unitShippingMinor !== null)
      throw new PreorderError("CONFLICT", "Shipping is already set.")
    const unit = minorOf(input.unitShippingMinor, "unit shipping")
    if (unit === null || unit <= BigInt(0))
      invalid("Enter the unit shipping price.", "unitShippingMinor")
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate) ||
      input.dueDate <= preorderToday(now)
    )
      invalid("Choose a due date after today.", "dueDate")
    const dueAt = preorderDateFromString(input.dueDate)
    const updated = await tx.preorderBooking.updateMany({
      where: {
        itemId: item.id,
        unitShippingMinor: null,
        status: { in: [...LIVE_BOOKING, "CONVERTED"] as never },
      },
      data: {
        unitShippingMinor: unit,
        shippingDueAt: dueAt,
        revision: { increment: 1 },
      },
    })
    await tx.preorderItem.update({
      where: { id: item.id },
      data: {
        unitShippingMinor: unit,
        shippingDueAt: dueAt,
        revision: { increment: 1 },
      },
    })
    return {
      bookingsUpdated: updated.count,
      item: await readPreorderItemInTransaction(tx, input, now),
    }
  })
}

function moneySummary(bookings: Awaited<ReturnType<typeof bookingsWithMoney>>) {
  let verifiedMinor = BigInt(0)
  let dueMinor = BigInt(0)
  let overdueBookings = 0
  for (const { booking, money } of bookings) {
    verifiedMinor += BigInt(money.paidMinor)
    if (
      ["HELD", "AWAITING_PAYMENT", "ACTIVE", "CONVERTED"].includes(money.status)
    )
      dueMinor += BigInt(money.balanceMinor)
    if (money.overdue) overdueBookings += 1
    void booking
  }
  return {
    verifiedMinor: verifiedMinor.toString(),
    stillDueMinor: dueMinor.toString(),
    overdueBookings,
  }
}

async function bookingsWithMoney(
  tx: Prisma.TransactionClient,
  item: PreorderItem,
  now: Date,
) {
  const rows = await tx.preorderBooking.findMany({
    where: { itemId: item.id },
    include: preorderBookingInclude,
    take: 2000,
  })
  return rows.map((booking) => ({
    booking,
    money: preorderBookingMoney(booking, item, now),
  }))
}

function projectItem(
  item: PreorderItem,
  counts: PreorderItemCounts,
  plan: ReturnType<typeof preorderPlanOf> & { id: string; version: number },
  now: Date,
) {
  return {
    id: item.id,
    shipmentId: item.shipmentId,
    shipmentLineId: item.shipmentLineId,
    storeId: item.storeId,
    bookId: item.bookId,
    catalogItemId: item.catalogItemId,
    offeringId: item.offeringId,
    status: item.status,
    revision: item.revision,
    minUnits: item.minUnits,
    maxUnits: item.maxUnits,
    commitDeadline: item.commitDeadline,
    paymentMode: item.paymentMode,
    holdHours: item.holdHours,
    lowPlacesThreshold: item.lowPlacesThreshold,
    graceDays: item.graceDays,
    currencyCode: item.currencyCode,
    unitPriceMinor: item.unitPriceMinor.toString(),
    shippingMode: item.shippingMode,
    unitShippingMinor: item.unitShippingMinor?.toString() ?? null,
    shippingDueDate: preorderDateOnly(item.shippingDueAt),
    shippingCalculator: item.shippingCalculator,
    termsText: item.termsText,
    bankAccountId: item.bankAccountId,
    plan,
    counts,
    quota: preorderQuotaView(item, counts, now),
    openedAt: item.openedAt,
    closedAt: item.closedAt,
    cancelledAt: item.cancelledAt,
    closeReason: item.closeReason,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  }
}

async function readPreorderItemInTransaction(
  tx: Prisma.TransactionClient,
  input: FinanceActor & { itemId: string },
  now: Date,
) {
  const item = await loadItem(tx, input)
  const [counts, plan, offering, bookings] = await Promise.all([
    readPreorderItemCounts(tx, [item.id], now),
    tx.preorderPaymentPlan.findUniqueOrThrow({
      where: { id: item.currentPlanId ?? "" },
    }),
    tx.sellableOffering.findFirst({
      where: { id: item.offeringId },
      select: { name: true, catalogItem: { select: { name: true } } },
    }),
    bookingsWithMoney(tx, item, now),
  ])
  return {
    ...projectItem(
      item,
      counts.get(item.id) as PreorderItemCounts,
      { id: plan.id, version: plan.version, ...preorderPlanOf(plan) },
      now,
    ),
    itemName: offering?.catalogItem.name ?? null,
    optionName: offering?.name ?? null,
    money: moneySummary(bookings),
  }
}

export type PreorderItemDetail = Awaited<
  ReturnType<typeof readPreorderItemInTransaction>
>

export function getPreorderItem(
  db: PrismaClient,
  input: FinanceActor & { itemId: string },
  now = new Date(),
) {
  return runInOwnTransaction(db, (tx) =>
    readPreorderItemInTransaction(tx, input, now),
  )
}

/** Preorder items of one shipment, with counts and money summary. */
export function listPreorderItems(
  db: PrismaClient,
  input: FinanceActor & { shipmentId: string },
  now = new Date(),
) {
  return runInOwnTransaction(db, async (tx) => {
    await assertFinanceManager(tx, input)
    const items = await tx.preorderItem.findMany({
      where: { tenantId: input.tenantId, shipmentId: input.shipmentId },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    })
    const result: PreorderItemDetail[] = []
    for (const item of items)
      result.push(
        await readPreorderItemInTransaction(
          tx,
          { ...input, itemId: item.id },
          now,
        ),
      )
    return { items: result }
  })
}

/** Records a shipment progress step shown once to every buyer. */
export function addPreorderShipmentUpdate(
  db: PrismaClient,
  input: FinanceActor & {
    bookId: string
    shipmentId: string
    stage: PreorderShipmentStage
    estimatedArrivalAt?: Date | null
    note?: string | null
  },
) {
  return runInOwnTransaction(db, async (tx) => {
    await assertFinanceManager(tx, input)
    const shipment = await tx.financeShipment.findFirst({
      where: {
        id: input.shipmentId,
        bookId: input.bookId,
        tenantId: input.tenantId,
      },
      select: { id: true },
    })
    if (!shipment) throw new PreorderError("NOT_FOUND", "Shipment not found.")
    const note = input.note?.trim() || null
    if (note && note.length > 400)
      invalid("Keep the note under 400 characters.")
    return tx.preorderShipmentUpdate.create({
      data: {
        tenantId: input.tenantId,
        shipmentId: shipment.id,
        stage: input.stage,
        estimatedArrivalAt: input.estimatedArrivalAt ?? null,
        note,
        actorUserId: input.actorUserId,
      },
    })
  })
}

export function listPreorderShipmentUpdates(
  db: PrismaClient,
  input: FinanceActor & { shipmentId: string },
) {
  return runInOwnTransaction(db, async (tx) => {
    await assertFinanceManager(tx, input)
    const updates = await tx.preorderShipmentUpdate.findMany({
      where: { tenantId: input.tenantId, shipmentId: input.shipmentId },
      orderBy: { createdAt: "desc" },
      take: 100,
    })
    return { updates }
  })
}
