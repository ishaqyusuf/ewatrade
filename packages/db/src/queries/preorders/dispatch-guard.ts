import type { Prisma } from "../../../generated/prisma/client"
import { CatalogError } from "../catalog-errors"

/**
 * CV-02: a converted preorder's goods are handed over only once its balance,
 * including shipping, is paid. Called by product fulfilment under the Order
 * lock; a no-op for Orders that didn't come from a preorder.
 */
export async function assertPreorderOrderDispatchable(
  tx: Prisma.TransactionClient,
  order: {
    id: string
    tenantId: string
    totalMinor: number
    amountPaidMinor: number
  },
) {
  // Fully paid Orders (most of them) skip the booking read.
  if (!(order.totalMinor - order.amountPaidMinor > 0)) return
  const booking = await tx.preorderBooking.findFirst({
    where: { tenantId: order.tenantId, orderId: order.id },
    select: { reference: true },
  })
  if (!booking) return
  throw new CatalogError(
    "INVALID_ORDER",
    `Preorder ${booking.reference} still has a balance due. Collect the remaining balance, including shipping, before handing over.`,
  )
}
