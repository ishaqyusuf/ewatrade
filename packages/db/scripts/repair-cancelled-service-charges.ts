/**
 * Repairs orders whose service work was cancelled before the owner's
 * "Cancel charge, refund" rule (30 Nov 2026) took the charge off: each
 * cancelled work line gets the same CANCELLED_WORK credit the cancel command
 * now records, keyed by its original cancellation event, so a rerun or a later
 * cancel adds nothing twice.
 *
 * QA businesses only. Dry run by default; pass --apply to write.
 *   APP_ENV=local DEV_PROFILE=local node ../../scripts/with-workspace-env.mjs \
 *     bun scripts/repair-cancelled-service-charges.ts [--apply]
 */
import { prisma } from "../src/client"
import { creditCancelledServiceWorkInTransaction } from "../src/queries/commercial-order-credits"
import { lockCommerceFinancialOrder } from "../src/queries/customer-ledger/commerce-locks"

const apply = process.argv.includes("--apply")

const lines = await prisma.serviceJobLine.findMany({
  where: {
    status: "CANCELLED",
    serviceJob: {
      tenant: { dataClassification: "QA" },
      commercialOrder: { status: { notIn: ["CANCELLED", "REFUNDED"] } },
    },
  },
  select: {
    id: true,
    allocatedQuantity: true,
    commercialOrderLineId: true,
    serviceJob: {
      select: {
        tenantId: true,
        commercialOrderId: true,
        commercialOrder: { select: { orderNumber: true, totalMinor: true } },
      },
    },
  },
})

let repaired = 0
for (const line of lines) {
  const event = await prisma.serviceWorkEvent.findFirst({
    where: {
      serviceJobLineId: line.id,
      tenantId: line.serviceJob.tenantId,
      toStatus: "CANCELLED",
    },
    orderBy: { createdAt: "desc" },
  })
  if (!event) continue
  const clientOperationId = `service-cancel:${event.id}`
  const existing = await prisma.commercialOrderCredit.findUnique({
    where: {
      tenantId_clientOperationId: {
        tenantId: line.serviceJob.tenantId,
        clientOperationId,
      },
    },
  })
  if (existing) continue
  const order = line.serviceJob.commercialOrder
  console.info(
    `${apply ? "Repairing" : "Would repair"} ${order.orderNumber} (total ${order.totalMinor}) line ${line.id}`,
  )
  if (!apply) continue
  await prisma.$transaction(
    async (tx) => {
      await lockCommerceFinancialOrder(tx, {
        orderId: line.serviceJob.commercialOrderId,
        tenantId: line.serviceJob.tenantId,
      })
      await creditCancelledServiceWorkInTransaction(tx, {
        actorUserId: event.actorUserId,
        cancelledQuantity: line.allocatedQuantity.toString(),
        clientOperationId,
        orderId: line.serviceJob.commercialOrderId,
        orderLineId: line.commercialOrderLineId,
        reason:
          `Work cancelled: ${event.reason?.trim() || "no reason given"}`.slice(
            0,
            500,
          ),
        tenantId: line.serviceJob.tenantId,
      })
    },
    { maxWait: 10_000, timeout: 30_000 },
  )
  repaired += 1
}
console.info(
  apply
    ? `Repaired ${repaired} cancelled work line(s).`
    : `Dry run: ${lines.length} cancelled line(s) checked. Pass --apply to write.`,
)
await prisma.$disconnect()
