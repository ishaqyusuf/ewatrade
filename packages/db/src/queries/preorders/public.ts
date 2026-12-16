import { createHash, createHmac, randomInt, randomUUID } from "node:crypto"
import { normalizeWhatsAppPhone } from "@ewatrade/customer-messages"
import {
  storefrontPreorderBookingSchema,
  storefrontPreorderCancelSchema,
} from "@ewatrade/storefront-contracts/preorders"
import {
  type PreorderShipmentStage,
  Prisma,
  type PrismaClient,
} from "../../../generated/prisma/client"
import { assertStoreConversationTextScreened } from "../store-conversation-text-safety"
import { resolveStorefrontCustomerScope } from "../storefront-customer-scope"
import {
  readStorefrontPurchaseFacts,
  resolveStorefrontOrderingScope,
} from "../storefront-orders"
import type { DbClient } from "../types"
import { PreorderError } from "./errors"
import {
  assertPreorderPlaces,
  effectivePreorderBookingStatus,
  lockPreorderItem,
  preorderQuotaView,
  readPreorderItemCounts,
} from "./quota"
import {
  preorderBookingInclude,
  preorderBookingMoney,
  preorderDateOnly,
  preorderPlanOf,
  preorderVerifiedMinor,
  readPreorderOrders,
} from "./view"

/**
 * Buyer-side preorder API. Scope always comes from the verified Host; the
 * browser never chooses the business, price, plan or places. Nothing here
 * returns another buyer's data: only counts.
 */

const TX = () => ({ maxWait: 10_000, timeout: 30_000 })
const BOOKINGS_PER_PHONE_PER_HOUR = 6
const BUYER_CANCELLABLE = ["HELD", "AWAITING_APPROVAL", "AWAITING_PAYMENT"]

const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex")

/** Deterministic per booking, so a timed-out submit can recover its link. */
export function storefrontPreorderToken(bookingId: string, secret: string) {
  if (!secret || secret.length < 32)
    throw new Error(
      "Configure a receipt signing key of at least 32 characters.",
    )
  return createHmac("sha256", secret)
    .update(`ewatrade:storefront-receipt:preorder:v1:${bookingId}`)
    .digest("base64url")
}

export const storefrontPreorderDigest = (token: string) => sha256(token)

const alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
function newReference() {
  let value = ""
  for (let index = 0; index < 6; index++)
    value += alphabet[randomInt(alphabet.length)]
  return `P-${value}`
}

function isUniqueViolation(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  )
}

async function progressByShipment(
  db: DbClient,
  tenantId: string,
  shipmentIds: string[],
) {
  const ids = [...new Set(shipmentIds)]
  // One indexed latest-update lookup per distinct shipment, in one round trip.
  const rows = ids.length
    ? await db.$queryRaw<
        Array<{
          id: string
          stage: PreorderShipmentStage | null
          createdAt: Date | null
          estimate: Date | null
        }>
      >(Prisma.sql`
    SELECT s.id, u.stage, u."createdAt",
           COALESCE(u."estimatedArrivalAt", s."expectedAt") AS estimate
    FROM "FinanceShipment" s
    LEFT JOIN LATERAL (
      SELECT stage, "estimatedArrivalAt", "createdAt"
      FROM "PreorderShipmentUpdate"
      WHERE "tenantId" = s."tenantId" AND "shipmentId" = s.id
      ORDER BY "createdAt" DESC, id DESC LIMIT 1
    ) u ON TRUE
    WHERE s."tenantId" = ${tenantId} AND s.id IN (${Prisma.join(ids)})
  `)
    : []
  const byId = new Map(rows.map((row) => [row.id, row]))
  return (shipmentId: string) => {
    const row = byId.get(shipmentId)
    return {
      stage: row?.stage ?? null,
      updatedAt: row?.createdAt?.toISOString() ?? null,
      estimatedArrivalAt: row?.estimate?.toISOString() ?? null,
    }
  }
}

/** Verified storefront scope. Normally resolved from the Host. */
export type PreorderStorefrontScope = {
  tenantId: string
  storeId: string
  storefrontItems: number | null
  countryCode: string | null
  businessName: string
}

/**
 * Host → scope. Server callers that already verified a scope (and tests) pass
 * `scope`; it is never read from the browser.
 */
async function orderingScope(
  db: DbClient,
  input: { host: string; scope?: PreorderStorefrontScope },
): Promise<PreorderStorefrontScope | null> {
  if (input.scope) return input.scope
  return resolveStorefrontOrderingScope(db, input.host)
}

async function customerScope(
  db: DbClient,
  input: { host: string; scope?: PreorderStorefrontScope },
) {
  if (input.scope) return input.scope
  return resolveStorefrontCustomerScope(db, input.host)
}

/**
 * Preorder facts for one public catalog item (one entry per offered option).
 * Places left appear only when low; the maximum itself is not shown.
 */
export async function getStorefrontPreorderFacts(
  db: PrismaClient,
  input: { host: string; itemId: string; scope?: PreorderStorefrontScope },
  now = new Date(),
) {
  const scope = await orderingScope(db, input)
  if (!scope) return { items: [] }
  const items = await db.preorderItem.findMany({
    where: {
      tenantId: scope.tenantId,
      storeId: scope.storeId,
      catalogItemId: input.itemId,
      status: { in: ["OPEN", "CLOSED"] },
    },
    orderBy: { createdAt: "asc" },
  })
  if (!items.length) return { items: [] }
  const [facts, counts, plans, progress] = await Promise.all([
    readStorefrontPurchaseFacts(
      db as unknown as Prisma.TransactionClient,
      scope,
      items.map((item) => ({
        itemId: item.catalogItemId,
        offeringId: item.offeringId,
      })),
    ),
    readPreorderItemCounts(
      db as unknown as Prisma.TransactionClient,
      items.map((item) => item.id),
      now,
    ),
    db.preorderPaymentPlan.findMany({
      where: {
        id: {
          in: items.flatMap((item) =>
            item.currentPlanId ? [item.currentPlanId] : [],
          ),
        },
      },
    }),
    progressByShipment(
      db,
      scope.tenantId,
      items.map((item) => item.shipmentId),
    ),
  ])
  const planById = new Map(plans.map((plan) => [plan.id, plan]))
  const result = items.flatMap((item) => {
    const fact = facts.get(item.offeringId)
    const plan = item.currentPlanId && planById.get(item.currentPlanId)
    if (!fact?.public || fact.unavailable || !plan) return []
    const quota = preorderQuotaView(
      item,
      counts.get(item.id) as NonNullable<ReturnType<typeof counts.get>>,
      now,
    )
    return [
      {
        preorderItemId: item.id,
        offeringId: item.offeringId,
        itemName: fact.itemName,
        optionName: fact.optionName,
        currencyCode: item.currencyCode,
        unitPriceMinor: Number(item.unitPriceMinor),
        shippingMode: item.shippingMode,
        unitShippingMinor:
          item.unitShippingMinor === null
            ? null
            : Number(item.unitShippingMinor),
        shippingDueDate: preorderDateOnly(item.shippingDueAt),
        paymentMode: item.paymentMode,
        holdHours: item.holdHours,
        commitDeadline: item.commitDeadline.toISOString(),
        state: quota.state,
        minUnits: item.minUnits,
        confirmedUnits: item.minUnits === null ? null : quota.confirmedUnits,
        placesLeft: quota.placesLow ? quota.placesLeft : null,
        acceptingBookings: quota.acceptingBookings,
        plan: { id: plan.id, ...preorderPlanOf(plan) },
        termsText: item.termsText,
        progress: progress(item.shipmentId),
      },
    ]
  })
  return { items: result }
}

export type StorefrontPreorderFacts = Awaited<
  ReturnType<typeof getStorefrontPreorderFacts>
>["items"][number]

export type CreateStorefrontPreorderBookingResult = {
  bookingId: string
  reference: string
  token: string
  status: "HELD" | "AWAITING_APPROVAL"
  holdExpiresAt: string | null
  replayed: boolean
}

/** Buyer books units. Idempotent on clientRequestId + payload. */
export async function createStorefrontPreorderBooking(
  db: PrismaClient,
  input: unknown,
  context: {
    host: string
    receiptSecret: string
    customerId?: string | null
    scope?: PreorderStorefrontScope
  },
  now = new Date(),
): Promise<CreateStorefrontPreorderBookingResult> {
  const value = storefrontPreorderBookingSchema.parse(input)
  const scope = await orderingScope(db, context)
  if (!scope)
    throw new PreorderError(
      "UNAVAILABLE",
      "This shop isn't taking bookings right now.",
    )
  const phone = normalizeWhatsAppPhone(
    value.customerPhone,
    scope.countryCode ?? "NG",
  )
  if (!phone)
    throw new PreorderError(
      "INVALID",
      "Enter a WhatsApp number we can reach, for example 0803 123 4567.",
      "customerPhone",
    )
  await assertStoreConversationTextScreened(value.customerName)
  const normalized = {
    preorderItemId: value.preorderItemId,
    quantity: value.quantity,
    customerName: value.customerName.trim(),
    customerPhone: phone.phoneE164,
    customerEmail: value.customerEmail?.trim() || null,
    observedPlanId: value.observedPlanId,
    customerId: context.customerId ?? null,
  }
  const hash = sha256(JSON.stringify(normalized))
  const replay = async () => {
    const previous = await db.preorderBooking.findUnique({
      where: {
        tenantId_clientRequestId: {
          tenantId: scope.tenantId,
          clientRequestId: value.clientRequestId,
        },
      },
      select: {
        id: true,
        reference: true,
        payloadHash: true,
        storeId: true,
        status: true,
        holdExpiresAt: true,
      },
    })
    if (!previous) return null
    if (previous.payloadHash !== hash || previous.storeId !== scope.storeId)
      throw new PreorderError(
        "REPLAY_MISMATCH",
        "This booking was already sent with different details. Refresh and try again.",
      )
    return {
      bookingId: previous.id,
      reference: previous.reference,
      token: storefrontPreorderToken(previous.id, context.receiptSecret),
      status: (previous.status === "AWAITING_APPROVAL"
        ? "AWAITING_APPROVAL"
        : "HELD") as CreateStorefrontPreorderBookingResult["status"],
      holdExpiresAt: previous.holdExpiresAt?.toISOString() ?? null,
      replayed: true,
    }
  }
  const existing = await replay()
  if (existing) return existing

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        const ref = await tx.preorderItem.findFirst({
          where: {
            id: value.preorderItemId,
            tenantId: scope.tenantId,
            storeId: scope.storeId,
          },
          select: { id: true },
        })
        if (!ref)
          throw new PreorderError(
            "UNAVAILABLE",
            "This preorder isn't taking bookings right now.",
          )
        const { item, quota } = await lockPreorderItem(tx, {
          tenantId: scope.tenantId,
          itemId: ref.id,
          now,
        })
        const facts = await readStorefrontPurchaseFacts(tx, scope, [
          { itemId: item.catalogItemId, offeringId: item.offeringId },
        ])
        const fact = facts.get(item.offeringId)
        if (!fact?.public || fact.unavailable)
          throw new PreorderError(
            "UNAVAILABLE",
            "This preorder isn't taking bookings right now.",
          )
        assertPreorderPlaces(quota, value.quantity)
        if (
          Number(item.unitPriceMinor) !== value.observedUnitPriceMinor ||
          (item.unitShippingMinor === null
            ? null
            : Number(item.unitShippingMinor)) !==
            value.observedUnitShippingMinor ||
          item.currentPlanId !== value.observedPlanId
        )
          throw new PreorderError(
            "PRICE_CHANGED",
            "The price or payment plan changed. Review it and book again.",
          )
        const recent = await tx.preorderBooking.count({
          where: {
            tenantId: scope.tenantId,
            customerPhone: phone.phoneE164,
            createdAt: { gt: new Date(now.getTime() - 60 * 60_000) },
          },
        })
        if (recent >= BOOKINGS_PER_PHONE_PER_HOUR)
          throw new PreorderError(
            "RATE_LIMITED",
            "You've made several bookings recently. Please wait a little or message the shop.",
          )
        const id = randomUUID()
        const token = storefrontPreorderToken(id, context.receiptSecret)
        const payToBook = item.paymentMode === "PAY_TO_BOOK"
        const holdExpiresAt = payToBook
          ? new Date(now.getTime() + item.holdHours * 3_600_000)
          : null
        const booking = await tx.preorderBooking.create({
          data: {
            id,
            tenantId: scope.tenantId,
            storeId: scope.storeId,
            itemId: item.id,
            planId: item.currentPlanId as string,
            reference: newReference(),
            customerName: normalized.customerName,
            customerPhone: normalized.customerPhone,
            customerEmail: normalized.customerEmail,
            storefrontCustomerId: normalized.customerId,
            quantity: value.quantity,
            currencyCode: item.currencyCode,
            unitPriceMinor: item.unitPriceMinor,
            unitShippingMinor: item.unitShippingMinor,
            shippingDueAt: item.shippingDueAt,
            termsText: item.termsText,
            termsAcceptedAt: now,
            status: payToBook ? "HELD" : "AWAITING_APPROVAL",
            holdExpiresAt,
            receiptTokenDigest: storefrontPreorderDigest(token),
            clientRequestId: value.clientRequestId,
            payloadHash: hash,
            createdAt: now,
          },
          select: { id: true, reference: true, status: true },
        })
        return {
          bookingId: booking.id,
          reference: booking.reference,
          token,
          status:
            booking.status as CreateStorefrontPreorderBookingResult["status"],
          holdExpiresAt: holdExpiresAt?.toISOString() ?? null,
          replayed: false,
        }
      }, TX())
    } catch (error) {
      if (!isUniqueViolation(error)) throw error
      const previous = await replay()
      if (previous) return previous
    }
  }
  throw new PreorderError(
    "UNAVAILABLE",
    "We couldn't save your booking. Please try again.",
  )
}

async function bookingByToken(
  db: DbClient,
  input: { host: string; token: string; scope?: PreorderStorefrontScope },
) {
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(input.token)) return null
  const business = await customerScope(db, input)
  if (!business) return null
  const booking = await db.preorderBooking.findFirst({
    where: {
      receiptTokenDigest: storefrontPreorderDigest(input.token),
      tenantId: business.tenantId,
      storeId: business.storeId,
    },
    include: { ...preorderBookingInclude, item: true },
  })
  return booking ? { booking, business } : null
}

/** Private booking page: this booking only, by its capability token. */
export async function getStorefrontPreorderBooking(
  db: PrismaClient,
  input: { host: string; token: string; scope?: PreorderStorefrontScope },
  now = new Date(),
) {
  const found = await bookingByToken(db, input)
  if (!found) return null
  const { booking, business } = found
  const item = booking.item
  const money = preorderBookingMoney(booking, item, now)
  const order = booking.orderId
    ? ((await readPreorderOrders(db, booking.tenantId, [booking.orderId])).get(
        booking.orderId,
      ) ?? null)
    : null
  // Converted: the Order owns the money; bank details stay while it is unpaid.
  const showBank =
    ["HELD", "AWAITING_PAYMENT", "ACTIVE"].includes(money.status) ||
    (order !== null && order.balanceMinor > 0 && order.stage !== "cancelled")
  const [offering, bank, progress] = await Promise.all([
    db.sellableOffering.findFirst({
      where: { id: item.offeringId, tenantId: booking.tenantId },
      select: { name: true, catalogItem: { select: { name: true } } },
    }),
    showBank && item.bankAccountId
      ? db.financeAccount.findFirst({
          where: { id: item.bankAccountId, bookId: item.bookId },
          select: {
            bankName: true,
            bankAccountNumber: true,
            bankAccountHolder: true,
          },
        })
      : null,
    progressByShipment(db, booking.tenantId, [item.shipmentId]).then((read) =>
      read(item.shipmentId),
    ),
  ])
  return {
    businessName: business.businessName,
    reference: booking.reference,
    status: money.status,
    revision: booking.revision,
    paymentMode: item.paymentMode,
    customerName: booking.customerName,
    itemName: offering?.catalogItem.name ?? null,
    optionName: offering?.name ?? null,
    quantity: booking.quantity,
    currencyCode: booking.currencyCode,
    unitPriceMinor: Number(booking.unitPriceMinor),
    unitShippingMinor:
      booking.unitShippingMinor === null
        ? null
        : Number(booking.unitShippingMinor),
    shippingPending: money.shippingPending,
    holdExpiresAt: booking.holdExpiresAt?.toISOString() ?? null,
    bookedAt: booking.createdAt.toISOString(),
    approvedAt: booking.approvedAt?.toISOString() ?? null,
    termsText: booking.termsText,
    termsAcceptedAt: booking.termsAcceptedAt.toISOString(),
    totalMinor: order?.totalMinor ?? money.totalMinor,
    paidMinor: order?.paidMinor ?? money.paidMinor,
    balanceMinor: order?.balanceMinor ?? money.balanceMinor,
    overdue: order ? false : money.overdue,
    nextDue: money.nextDue,
    lines: money.lines,
    bank: bank?.bankAccountNumber
      ? {
          bankName: bank.bankName,
          accountNumber: bank.bankAccountNumber,
          accountHolder: bank.bankAccountHolder,
        }
      : null,
    progress,
    canCancel:
      BUYER_CANCELLABLE.includes(money.status) &&
      preorderVerifiedMinor(booking.payments) === BigInt(0),
    orderId: booking.orderId,
    /** Present after conversion: follow this Order's lifecycle. */
    order: order
      ? {
          orderNumber: order.orderNumber,
          stage: order.stage,
          paymentStatus: order.paymentStatus,
        }
      : null,
  }
}

export type StorefrontPreorderBooking = NonNullable<
  Awaited<ReturnType<typeof getStorefrontPreorderBooking>>
>

/** Buyer cancels while nothing has been paid. Frees the places at once. */
export async function cancelStorefrontPreorderBooking(
  db: PrismaClient,
  input: {
    host: string
    token: string
    request: unknown
    scope?: PreorderStorefrontScope
  },
  now = new Date(),
) {
  const value = storefrontPreorderCancelSchema.parse(input.request)
  const found = await bookingByToken(db, input)
  if (!found) throw new PreorderError("NOT_FOUND", "Booking not found.")
  return db.$transaction(async (tx) => {
    await lockPreorderItem(tx, {
      tenantId: found.booking.tenantId,
      itemId: found.booking.itemId,
      now,
    })
    const booking = await tx.preorderBooking.findUniqueOrThrow({
      where: { id: found.booking.id },
      include: { payments: { select: { id: true }, take: 1 } },
    })
    const status = effectivePreorderBookingStatus(booking, now)
    if (
      booking.revision !== value.expectedRevision ||
      !BUYER_CANCELLABLE.includes(status) ||
      booking.payments.length
    )
      throw new PreorderError(
        "STALE",
        "This booking can no longer be cancelled here. Refresh or message the shop.",
      )
    await tx.preorderBooking.update({
      where: { id: booking.id },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        cancelledBy: "BUYER",
        cancelReason: "Cancelled by the buyer",
        holdExpiresAt: null,
        revision: { increment: 1 },
      },
    })
    return { status: "CANCELLED" as const }
  }, TX())
}
