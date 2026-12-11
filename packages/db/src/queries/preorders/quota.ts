import {
  type PreorderItemState,
  preorderPlacesLow,
} from "@ewatrade/storefront-contracts/preorders"
import type {
  PreorderBookingStatus,
  PreorderItem,
  Prisma,
} from "../../../generated/prisma/client"
import { PreorderError } from "./errors"

/**
 * Quota engine. Places are units, not people. A place is taken by a booking
 * that is held (hold not yet lapsed), awaiting approval, awaiting payment,
 * active or converted. The minimum counts active (first payment verified) and
 * converted units only.
 *
 * Hold expiry is lazy: reads treat a lapsed hold as expired, and every writer
 * that changes places persists the expiry under the item row lock first. No
 * cron (Trigger.dev budget).
 */

export const PREORDER_PLACE_STATUSES: PreorderBookingStatus[] = [
  "HELD",
  "AWAITING_APPROVAL",
  "AWAITING_PAYMENT",
  "ACTIVE",
  "CONVERTED",
]

export function effectivePreorderBookingStatus(
  booking: { status: PreorderBookingStatus; holdExpiresAt: Date | null },
  now: Date,
): PreorderBookingStatus {
  if (
    booking.status === "HELD" &&
    booking.holdExpiresAt &&
    booking.holdExpiresAt.getTime() <= now.getTime()
  )
    return "EXPIRED"
  return booking.status
}

export type PreorderItemCounts = {
  placedUnits: number
  heldUnits: number
  awaitingApprovalUnits: number
  awaitingPaymentUnits: number
  activeUnits: number
  convertedUnits: number
  liveBookings: number
}

const EMPTY: PreorderItemCounts = {
  placedUnits: 0,
  heldUnits: 0,
  awaitingApprovalUnits: 0,
  awaitingPaymentUnits: 0,
  activeUnits: 0,
  convertedUnits: 0,
  liveBookings: 0,
}

/** Unit counts per item at `now`, treating lapsed holds as expired. */
export async function readPreorderItemCounts(
  tx: Prisma.TransactionClient,
  itemIds: string[],
  now: Date,
): Promise<Map<string, PreorderItemCounts>> {
  const result = new Map<string, PreorderItemCounts>()
  if (!itemIds.length) return result
  const rows = await tx.preorderBooking.groupBy({
    by: ["itemId", "status"],
    where: {
      itemId: { in: itemIds },
      status: { in: PREORDER_PLACE_STATUSES },
      OR: [
        { status: { not: "HELD" } },
        { holdExpiresAt: null },
        { holdExpiresAt: { gt: now } },
      ],
    },
    _sum: { quantity: true },
    _count: { _all: true },
  })
  for (const id of itemIds) result.set(id, { ...EMPTY })
  for (const row of rows) {
    const counts = result.get(row.itemId) as PreorderItemCounts
    const units = row._sum.quantity ?? 0
    counts.placedUnits += units
    counts.liveBookings += row._count._all
    if (row.status === "HELD") counts.heldUnits += units
    else if (row.status === "AWAITING_APPROVAL")
      counts.awaitingApprovalUnits += units
    else if (row.status === "AWAITING_PAYMENT")
      counts.awaitingPaymentUnits += units
    else if (row.status === "ACTIVE") counts.activeUnits += units
    else if (row.status === "CONVERTED") counts.convertedUnits += units
  }
  return result
}

export type PreorderQuotaView = {
  state: PreorderItemState
  placedUnits: number
  confirmedUnits: number
  minUnits: number | null
  maxUnits: number | null
  placesLeft: number | null
  placesLow: boolean
  minReached: boolean
  deadlinePassed: boolean
  acceptingBookings: boolean
}

/** Derived Gathering / Confirmed / Fully booked state; nothing is stored. */
export function preorderQuotaView(
  item: Pick<
    PreorderItem,
    "status" | "minUnits" | "maxUnits" | "commitDeadline" | "lowPlacesThreshold"
  >,
  counts: PreorderItemCounts,
  now: Date,
): PreorderQuotaView {
  const confirmedUnits = counts.activeUnits + counts.convertedUnits
  const placesLeft =
    item.maxUnits === null
      ? null
      : Math.max(0, item.maxUnits - counts.placedUnits)
  const fullyBooked = placesLeft !== null && placesLeft <= 0
  const deadlinePassed = now.getTime() > item.commitDeadline.getTime()
  const minReached = item.minUnits === null || confirmedUnits >= item.minUnits
  const state: PreorderItemState =
    item.status !== "OPEN"
      ? "CLOSED"
      : fullyBooked
        ? "FULLY_BOOKED"
        : deadlinePassed
          ? "DEADLINE_PASSED"
          : minReached
            ? "CONFIRMED"
            : "GATHERING"
  return {
    state,
    placedUnits: counts.placedUnits,
    confirmedUnits,
    minUnits: item.minUnits,
    maxUnits: item.maxUnits,
    placesLeft,
    placesLow: preorderPlacesLow({
      maxUnits: item.maxUnits,
      placesLeft,
      lowPlacesThreshold: item.lowPlacesThreshold,
    }),
    minReached,
    deadlinePassed,
    acceptingBookings: state === "GATHERING" || state === "CONFIRMED",
  }
}

/**
 * Locks the item row for a places-changing write and persists lapsed holds.
 * Every booking create, approval, reactivation and cancellation goes through
 * here, so two buyers racing for the last unit get one winner.
 */
export async function lockPreorderItem(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; itemId: string; now: Date },
) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM "PreorderItem"
    WHERE id = ${input.itemId} AND "tenantId" = ${input.tenantId}
    FOR UPDATE`
  if (!rows[0]) throw new PreorderError("NOT_FOUND", "Preorder item not found.")
  await tx.preorderBooking.updateMany({
    where: {
      itemId: input.itemId,
      status: "HELD",
      holdExpiresAt: { lte: input.now },
    },
    data: { status: "EXPIRED", revision: { increment: 1 } },
  })
  const item = await tx.preorderItem.findUniqueOrThrow({
    where: { id: input.itemId },
  })
  const counts = (await readPreorderItemCounts(tx, [item.id], input.now)).get(
    item.id,
  ) as PreorderItemCounts
  return { item, counts, quota: preorderQuotaView(item, counts, input.now) }
}

/** Refuses a request for more units than are left, with buyer-facing words. */
export function assertPreorderPlaces(
  quota: PreorderQuotaView,
  quantity: number,
) {
  if (quota.state === "CLOSED")
    throw new PreorderError(
      "UNAVAILABLE",
      "This preorder isn't taking bookings right now.",
    )
  if (quota.state === "FULLY_BOOKED")
    throw new PreorderError("FULLY_BOOKED", "Fully booked.")
  if (quota.state === "DEADLINE_PASSED")
    throw new PreorderError(
      "DEADLINE_PASSED",
      "Booking for this preorder has closed.",
    )
  if (quota.placesLeft !== null && quantity > quota.placesLeft)
    throw new PreorderError(
      "FULLY_BOOKED",
      quota.placesLeft === 1
        ? "Only 1 place is left."
        : `Only ${quota.placesLeft} places are left.`,
      "quantity",
    )
}
