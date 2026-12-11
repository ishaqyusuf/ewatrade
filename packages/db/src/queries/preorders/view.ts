import {
  type PreorderPlan,
  type PreorderPlanRow,
  buildPreorderSchedule,
  preorderScheduleState,
} from "@ewatrade/storefront-contracts/preorders"
import type {
  PreorderBooking,
  PreorderItem,
  PreorderPayment,
  PreorderPaymentPlan,
  Prisma,
} from "../../../generated/prisma/client"
import { storefrontOrderStage } from "../storefront-orders"
import { effectivePreorderBookingStatus } from "./quota"

/** West Africa Time; the pilot's businesses are Nigerian. */
export const PREORDER_UTC_OFFSET_MINUTES = 60

export function preorderPlanOf(
  plan: Pick<PreorderPaymentPlan, "kind" | "valueMode" | "rows">,
): PreorderPlan {
  return {
    kind: plan.kind,
    valueMode: plan.valueMode,
    rows: plan.rows as unknown as PreorderPlanRow[],
  }
}

/** Date-only values are stored at UTC midnight. */
export function preorderDateOnly(value: Date | null) {
  return value ? value.toISOString().slice(0, 10) : null
}

export function preorderDateFromString(value: string) {
  return new Date(`${value}T00:00:00.000Z`)
}

/** The business-local calendar date for `now`. */
export function preorderToday(now: Date) {
  return new Date(now.getTime() + PREORDER_UTC_OFFSET_MINUTES * 60_000)
    .toISOString()
    .slice(0, 10)
}

export type PreorderBookingWithMoney = PreorderBooking & {
  plan: PreorderPaymentPlan
  payments: PreorderPayment[]
}

export function preorderVerifiedMinor(payments: PreorderPayment[]) {
  return payments.reduce(
    (sum, p) => sum + (p.amountMinor - p.refundedMinor),
    BigInt(0),
  )
}

/** Booking money: schedule, verified money, next due, overdue. */
export function preorderBookingMoney(
  booking: PreorderBookingWithMoney,
  item: Pick<PreorderItem, "paymentMode" | "shippingMode" | "graceDays">,
  now: Date,
) {
  const lines = buildPreorderSchedule({
    plan: preorderPlanOf(booking.plan),
    unitPriceMinor: Number(booking.unitPriceMinor),
    quantity: booking.quantity,
    unitShippingMinor:
      booking.unitShippingMinor === null
        ? null
        : Number(booking.unitShippingMinor),
    shippingMode: item.shippingMode,
    shippingDueDate: preorderDateOnly(booking.shippingDueAt),
  })
  const status = effectivePreorderBookingStatus(booking, now)
  const live = ["HELD", "AWAITING_PAYMENT", "ACTIVE", "CONVERTED"].includes(
    status,
  )
  const startedAt =
    item.paymentMode === "VERIFY_THEN_PAY"
      ? booking.approvedAt
      : booking.createdAt
  const state = preorderScheduleState({
    lines,
    paidMinor: Number(preorderVerifiedMinor(booking.payments)),
    startedAt: live ? startedAt : null,
    now,
    graceDays: item.graceDays,
    utcOffsetMinutes: PREORDER_UTC_OFFSET_MINUTES,
  })
  const atBookingMinor = lines
    .filter((line) => line.atBooking)
    .reduce((sum, line) => sum + line.amountMinor, 0)
  return {
    status,
    ...state,
    overdue: live && state.overdue,
    /** Due at booking (deposit or full, plus fixed shipping). */
    atBookingMinor,
    shippingPending: booking.unitShippingMinor === null,
  }
}

export type PreorderBookingMoney = ReturnType<typeof preorderBookingMoney>

export const preorderBookingInclude = {
  plan: true,
  payments: { orderBy: { receivedAt: "asc" } },
} satisfies Prisma.PreorderBookingInclude

/** CV-03: after conversion the booking follows its canonical Order. */
export async function readPreorderOrders(
  db: Pick<Prisma.TransactionClient, "commercialOrder">,
  tenantId: string,
  orderIds: string[],
) {
  const rows = orderIds.length
    ? await db.commercialOrder.findMany({
        where: { tenantId, id: { in: orderIds } },
        select: {
          id: true,
          orderNumber: true,
          status: true,
          paymentStatus: true,
          totalMinor: true,
          amountPaidMinor: true,
        },
      })
    : []
  return new Map(
    rows.map((order) => {
      const stage = storefrontOrderStage({ status: "CONFIRMED", order })
      return [
        order.id,
        {
          orderId: order.id,
          orderNumber: order.orderNumber,
          status: order.status,
          paymentStatus: order.paymentStatus,
          /** Same stages as storefront order receipts. */
          stage,
          totalMinor: order.totalMinor,
          paidMinor: Math.min(order.amountPaidMinor, order.totalMinor),
          balanceMinor: Math.max(0, order.totalMinor - order.amountPaidMinor),
        },
      ]
    }),
  )
}

export type PreorderOrderFollow = NonNullable<
  ReturnType<Awaited<ReturnType<typeof readPreorderOrders>>["get"]>
>
