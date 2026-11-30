import { randomUUID } from "node:crypto"

import { expect, test } from "bun:test"
import { describeWithServiceCommerceDatabase } from "./acceptance/service-commerce/database"
import { getServiceJob, transitionServiceJobLine } from "./service-work"

// Owner rule, 30 Nov 2026: "Cancel charge, refund".
describeWithServiceCommerceDatabase(
  "cancelled service work and its charge",
  () => {
    test("cancelling work takes its charge off the order once; paid money becomes refundable; an unpaid order closes", async () => {
      const { prisma: db } = await import("../client")
      const suffix = randomUUID()
      const user = await db.user.create({
        data: {
          email: `service-cancel-charge-${suffix}@example.invalid`,
          name: "Ada Cancel",
        },
      })
      let tenantId: string | undefined
      try {
        const tenant = await db.tenant.create({
          data: {
            dataClassification: "QA",
            enabledModes: ["MERCHANT"],
            name: "Cancel charge QA",
            slug: `service-cancel-charge-${suffix}`,
            type: "MERCHANT",
            users: {
              create: { role: "OWNER", status: "ACTIVE", userId: user.id },
            },
          },
        })
        tenantId = tenant.id
        const store = await db.store.create({
          data: {
            name: "Cancel charge QA",
            slug: `cancel-charge-${suffix}`,
            status: "ACTIVE",
            tenantId: tenant.id,
          },
        })
        const item = await db.catalogItem.create({
          data: {
            kind: "SERVICE",
            name: "Laundry",
            slug: `laundry-${suffix}`,
            status: "ACTIVE",
            tenantId: tenant.id,
            service: { create: {} },
          },
        })
        const variant = await db.sellableVariant.create({
          data: {
            catalogItemId: item.id,
            isDefault: true,
            key: "default",
            name: "Laundry",
            status: "ACTIVE",
          },
        })
        const offering = await db.sellableOffering.create({
          data: {
            catalogItemId: item.id,
            currencyCode: "NGN",
            fixedPriceMinor: 100_000,
            key: "laundry",
            kind: "SERVICE",
            name: "Laundry",
            pricingPolicy: "FIXED",
            status: "ACTIVE",
            tenantId: tenant.id,
            variantId: variant.id,
            serviceOffering: {
              create: {
                authorizationPolicy: "ON_ORDER_CONFIRMATION",
                workPolicy: "TRACKED",
              },
            },
          },
        })
        async function jobFor(
          name: string,
          splits: string[],
          paidMinor: number,
        ) {
          const order = await db.commercialOrder.create({
            data: {
              amountPaidMinor: paidMinor,
              clientOrderId: `cancel-charge:${name}:${suffix}`,
              createdByUserId: user.id,
              currencyCode: "NGN",
              orderNumber: `QA-cancel-${name}-${suffix}`,
              payloadHash: `qa:cancel-charge:${name}:${suffix}`,
              paymentStatus: paidMinor > 0 ? "PARTIALLY_PAID" : "PENDING",
              status: "CONFIRMED",
              storeId: store.id,
              subtotalMinor: 200_000,
              tenantId: tenant.id,
              totalMinor: 200_000,
              lines: {
                create: {
                  kind: "SERVICE",
                  offeringId: offering.id,
                  quantity: "2",
                  totalMinor: 200_000,
                  unitPriceMinor: 100_000,
                },
              },
            },
            include: { lines: true },
          })
          const orderLine = order.lines[0]
          if (!orderLine) throw new Error("Order fixture has no line")
          if (paidMinor > 0)
            await db.commercialOrderPayment.create({
              data: {
                amountMinor: paidMinor,
                clientPaymentId: `deposit:${name}:${suffix}`,
                method: "CASH",
                orderId: order.id,
                recordedByUserId: user.id,
                storeId: store.id,
                tenantId: tenant.id,
              },
            })
          const job = await db.serviceJob.create({
            data: {
              clientJobId: `cancel-charge-job:${name}:${suffix}`,
              commercialOrderId: order.id,
              createdByUserId: user.id,
              storeId: store.id,
              tenantId: tenant.id,
            },
          })
          const lines = []
          for (const quantity of splits)
            lines.push(
              await db.serviceJobLine.create({
                data: {
                  allocatedQuantity: quantity,
                  allocationSnapshot: { fixture: "service-cancel-charge" },
                  authorizationPolicy: "ON_ORDER_CONFIRMATION",
                  authorizationSource: "order_confirmation",
                  authorizationStatus: "AUTHORIZED",
                  authorizedAt: new Date(),
                  commercialOrderLineId: orderLine.id,
                  serviceJobId: job.id,
                  status: "QUEUED",
                },
              }),
            )
          return { order, job, lines }
        }
        const cancel = (lineId: string, revision: number, commandId: string) =>
          transitionServiceJobLine(db, {
            actorUserId: user.id,
            clientCommandId: commandId,
            expectedRevision: revision,
            lineId,
            reason: "Customer withdrew",
            schemaVersion: 1,
            source: "integration_test",
            tenantId: tenant.id,
            toStatus: "cancelled",
          })

        // Paid ₦500 on a ₦2,000 job split in two: each cancel takes off ₦1,000.
        const paid = await jobFor("paid", ["1", "1"], 50_000)
        const [first, second] = paid.lines
        if (!first || !second) throw new Error("Job fixture has no lines")
        const firstCommand = `cancel-first:${suffix}`
        const half = await cancel(first.id, first.revision, firstCommand)
        expect(half.orderTotalMinor).toBe(100_000)
        expect(half.balanceDueMinor).toBe(50_000)
        expect(half.refundableMinor).toBe(0)
        // The same command again changes nothing.
        await cancel(first.id, first.revision, firstCommand)
        expect(
          await db.commercialOrderCredit.count({
            where: { orderId: paid.order.id },
          }),
        ).toBe(1)
        const all = await cancel(
          second.id,
          second.revision,
          `cancel-second:${suffix}`,
        )
        expect(all.orderTotalMinor).toBe(0)
        expect(all.balanceDueMinor).toBe(0)
        expect(all.refundableMinor).toBe(50_000)
        const paidOrder = await db.commercialOrder.findUniqueOrThrow({
          where: { id: paid.order.id },
          include: { credits: true },
        })
        expect(paidOrder.creditMinor).toBe(200_000)
        expect(paidOrder.status).toBe("CONFIRMED")
        expect(paidOrder.credits.map((credit) => credit.kind)).toEqual([
          "CANCELLED_WORK",
          "CANCELLED_WORK",
        ])
        // The deposit is still on record for the refund.
        expect(paidOrder.amountPaidMinor).toBe(50_000)

        // Nothing paid: the order closes with nothing owed.
        const unpaid = await jobFor("unpaid", ["2"], 0)
        const only = unpaid.lines[0]
        if (!only) throw new Error("Job fixture has no line")
        const closed = await cancel(
          only.id,
          only.revision,
          `cancel-only:${suffix}`,
        )
        expect(closed.balanceDueMinor).toBe(0)
        expect(closed.refundableMinor).toBe(0)
        const unpaidOrder = await db.commercialOrder.findUniqueOrThrow({
          where: { id: unpaid.order.id },
        })
        expect(unpaidOrder.status).toBe("CANCELLED")
        expect(unpaidOrder.totalMinor).toBe(0)
        const reread = await getServiceJob(db, {
          jobId: unpaid.job.id,
          tenantId: tenant.id,
        })
        expect(reread?.summary).toBe("cancelled")
      } finally {
        if (tenantId) {
          const id = tenantId
          await db.$transaction(
            async (tx) => {
              await tx.serviceWorkEvent.deleteMany({ where: { tenantId: id } })
              await tx.serviceJob.deleteMany({ where: { tenantId: id } })
              await tx.commercialOrderPayment.deleteMany({
                where: { tenantId: id },
              })
              await tx.commercialOrder.deleteMany({ where: { tenantId: id } })
              await tx.catalogItem.deleteMany({ where: { tenantId: id } })
              await tx.tenant.delete({ where: { id } })
            },
            { timeout: 30_000 },
          )
        }
        await db.user.delete({ where: { id: user.id } })
      }
    }, 120_000)
  },
)
