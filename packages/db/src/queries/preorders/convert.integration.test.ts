import { expect, setDefaultTimeout, test } from "bun:test"
import { randomUUID } from "node:crypto"
import { describeWithServiceCommerceDatabase } from "../acceptance/service-commerce/database"
import { getCustomerFundsReservedInTransaction } from "../customer-ledger/funds-reservations"
import { createFinanceBook } from "../finance/accounts"
import { createFinanceShipment } from "../finance/shipments"
import { createFinanceSupplier } from "../finance/supplier-writes"
import { convertPreorderBookings, getPreorderConversionReview } from "./convert"
import { assertPreorderOrderDispatchable } from "./dispatch-guard"
import { createPreorderItem, openPreorderItem } from "./items"
import { getPreorderBooking, recordPreorderTransfer } from "./money"
import {
  type PreorderStorefrontScope,
  createStorefrontPreorderBooking,
  getStorefrontPreorderBooking,
} from "./public"

setDefaultTimeout(600_000)

const SECRET = "preorder-convert-receipt-secret-0123456789abcdef"
const HOUR = 3_600_000
const DAY = 24 * HOUR

/** Private tenant with a stocked product, mapped shipment line and bank account. */
async function fixture() {
  const { prisma: db } = await import("../../client")
  const suffix = randomUUID()
  let tenantId: string | undefined
  let bookId: string | undefined
  const user = await db.user.create({
    data: {
      email: `preorder-convert-${suffix}@example.invalid`,
      name: "Preorder convert",
    },
  })

  async function cleanup() {
    await db.$transaction(
      async (tx) => {
        if (tenantId) {
          await tx.preorderTransferReview.deleteMany({ where: { tenantId } })
          await tx.preorderPayment.deleteMany({ where: { tenantId } })
          await tx.preorderBooking.deleteMany({ where: { tenantId } })
          await tx.preorderItem.updateMany({
            where: { tenantId },
            data: { currentPlanId: null },
          })
          await tx.preorderPaymentPlan.deleteMany({ where: { tenantId } })
          await tx.preorderItem.deleteMany({ where: { tenantId } })
          await tx.commercialOrderPayment.deleteMany({ where: { tenantId } })
          await tx.customerLedgerCommand.deleteMany({ where: { tenantId } })
          await tx.customerLedgerAllocationRelease.deleteMany({
            where: { allocation: { credit: { tenantId } } },
          })
          await tx.customerLedgerAllocation.deleteMany({
            where: { credit: { tenantId } },
          })
          await tx.customerLedgerReceipt.deleteMany({
            where: { entry: { tenantId } },
          })
          await tx.customerLedgerEntry.deleteMany({ where: { tenantId } })
          await tx.customerLedgerAccount.deleteMany({ where: { tenantId } })
          await tx.productFulfillment.deleteMany({
            where: { orderLine: { order: { tenantId } } },
          })
          await tx.stockReservation.deleteMany({ where: { tenantId } })
        }
        if (bookId) {
          await tx.financeCommand.deleteMany({ where: { bookId } })
          await tx.financeJournalLine.deleteMany({ where: { bookId } })
          await tx.financeJournalEntry.deleteMany({ where: { bookId } })
        }
        if (tenantId) {
          await tx.commercialOrder.deleteMany({ where: { tenantId } })
          await tx.stockMovement.deleteMany({
            where: { operation: { tenantId } },
          })
          await tx.stockOperation.deleteMany({ where: { tenantId } })
        }
        if (bookId) {
          await tx.financeShipmentLine.deleteMany({
            where: { shipment: { bookId } },
          })
          await tx.financeShipmentRate.deleteMany({
            where: { shipment: { bookId } },
          })
          await tx.financeShipment.deleteMany({ where: { bookId } })
          await tx.financeSupplierAccount.deleteMany({ where: { bookId } })
          await tx.financeAccount.deleteMany({ where: { bookId } })
          await tx.financeBook.deleteMany({ where: { id: bookId } })
        }
        if (tenantId) {
          await tx.stockBalanceSource.deleteMany({ where: { tenantId } })
          await tx.businessActivityEvent.deleteMany({ where: { tenantId } })
          await tx.customer.deleteMany({ where: { tenantId } })
          await tx.catalogItem.deleteMany({ where: { tenantId } })
          await tx.store.deleteMany({ where: { tenantId } })
          await tx.membership.deleteMany({ where: { tenantId } })
          await tx.tenant.deleteMany({ where: { id: tenantId } })
        }
        await tx.user.deleteMany({ where: { id: user.id } })
      },
      { maxWait: 10_000, timeout: 60_000 },
    )
  }

  try {
    const tenant = await db.tenant.create({
      data: {
        slug: `preorder-convert-${suffix}`,
        name: "Preorder convert",
        type: "MERCHANT",
        enabledModes: ["MERCHANT"],
        dataClassification: "QA",
        users: {
          create: { userId: user.id, role: "OWNER", status: "ACTIVE" },
        },
      },
    })
    tenantId = tenant.id
    const actor = { tenantId: tenant.id, actorUserId: user.id }
    const store = await db.store.create({
      data: {
        tenantId: tenant.id,
        slug: `preorder-convert-${suffix}`,
        name: "Preorder convert store",
        status: "ACTIVE",
      },
    })
    const item = await db.catalogItem.create({
      data: {
        tenantId: tenant.id,
        slug: `preorder-convert-${suffix}`,
        kind: "PRODUCT",
        status: "ACTIVE",
        name: "Lace fabric",
        product: { create: {} },
        variants: {
          create: {
            key: "default",
            name: "Default",
            isDefault: true,
            status: "ACTIVE",
          },
        },
      },
      include: { product: true, variants: true },
    })
    const product = item.product
    const variant = item.variants[0]
    if (!product || !variant) throw new Error("Incomplete product")
    const configuration = await db.unitConfigurationVersion.create({
      data: {
        productId: product.id,
        version: 1,
        status: "CURRENT",
        canonicalBalanceScale: 18,
        units: {
          create: {
            key: "unit",
            name: "unit",
            factor: "1",
            stockBehavior: "CANONICAL_SHARED",
            transactionScale: 0,
          },
        },
      },
      include: { units: true },
    })
    const unit = configuration.units[0]
    if (!unit) throw new Error("Missing unit")
    await db.catalogProduct.update({
      where: { id: product.id },
      data: { currentUnitConfigurationVersionId: configuration.id },
    })
    const balance = await db.stockBalanceSource.create({
      data: {
        tenantId: tenant.id,
        storeId: store.id,
        productId: product.id,
        variantId: variant.id,
        inventoryUnitId: unit.id,
        kind: "SHARED_POOL",
      },
    })
    const offering = await db.sellableOffering.create({
      data: {
        tenantId: tenant.id,
        catalogItemId: item.id,
        variantId: variant.id,
        key: "default",
        kind: "PRODUCT_UNIT",
        status: "ACTIVE",
        name: "Lace fabric",
        pricingPolicy: "FIXED",
        fixedPriceMinor: 5_000_000,
        currencyCode: "NGN",
        productUnitOffering: {
          create: { tenantId: tenant.id, inventoryUnitId: unit.id },
        },
        storeAvailability: { create: { storeId: store.id, isAvailable: true } },
      },
    })
    const book = await createFinanceBook(db, {
      ...actor,
      startsAt: new Date("2026-01-01T00:00:00Z"),
    })
    bookId = book.id
    const bank = await db.financeAccount.update({
      where: { bookId_code: { bookId: book.id, code: "1100" } },
      data: { bankName: "Test Bank", bankAccountNumber: "0123456789" },
    })
    const supplier = await createFinanceSupplier(db, {
      ...actor,
      bookId: book.id,
      clientCommandId: `convert-supplier-${suffix}`,
      code: `CV-${suffix.slice(0, 8)}`,
      name: "Lagos agent",
    })
    const shipment = await createFinanceShipment(db, {
      ...actor,
      bookId: book.id,
      clientCommandId: `convert-shipment-${suffix}`,
      supplierId: supplier.id,
      storeId: store.id,
      name: "Lace consignment",
      freightAmount: "0",
      freightCurrencyCode: "NGN",
      rates: [],
      lines: [
        {
          description: "Lace fabric",
          balanceSourceId: balance.id,
          enteredInventoryUnitId: unit.id,
          expectedQuantity: "3",
          sourceCurrencyCode: "NGN",
          sourceUnitPrice: "30000",
        },
      ],
    })
    const line = await db.financeShipmentLine.findFirstOrThrow({
      where: { shipmentId: shipment.id },
    })
    const scope: PreorderStorefrontScope = {
      tenantId: tenant.id,
      storeId: store.id,
      storefrontItems: null,
      countryCode: "NG",
      businessName: "Preorder convert",
    }
    /** Stand-in for the existing shipment receipt: units arrive on the line and in stock. */
    const arrive = (units: number) =>
      db.$transaction([
        db.financeShipmentLine.update({
          where: { id: line.id },
          data: { receivedQuantity: String(units) },
        }),
        db.stockBalanceSource.update({
          where: { id: balance.id },
          data: { onHandQuantity: String(units) },
        }),
      ])
    return {
      db,
      actor,
      book,
      bank,
      item,
      offering,
      shipment,
      line,
      scope,
      arrive,
      cleanup,
    }
  } catch (error) {
    await cleanup()
    throw error
  }
}

describeWithServiceCommerceDatabase("preorder arrival to Orders", () => {
  test("partial arrival, advances applied once, no second cash, dispatch gate, Order follow", async () => {
    const f = await fixture()
    try {
      const { db, actor } = f
      const now = new Date(Date.now() - 2 * HOUR)
      const created = await createPreorderItem(
        db,
        {
          ...actor,
          bookId: f.book.id,
          shipmentId: f.shipment.id,
          shipmentLineId: f.line.id,
          offeringId: f.offering.id,
          maxUnits: 3,
          commitDeadline: new Date(now.getTime() + 20 * DAY),
          paymentMode: "PAY_TO_BOOK",
          unitPriceMinor: "5000000",
          shippingMode: "FIXED",
          unitShippingMinor: "500000",
          termsText: "Balance before collection.",
          bankAccountId: f.bank.id,
          plan: {
            kind: "PLAN",
            valueMode: "PERCENT",
            rows: [
              { dueKind: "AT_BOOKING", value: "50" },
              {
                dueKind: "DATE",
                dueDate: new Date(now.getTime() + 10 * DAY)
                  .toISOString()
                  .slice(0, 10),
              },
            ],
          },
        },
        now,
      )
      const opened = await openPreorderItem(
        db,
        { ...actor, itemId: created.id, expectedRevision: created.revision },
        now,
      )
      const book = (name: string, phone: string, quantity: number, at: Date) =>
        createStorefrontPreorderBooking(
          db,
          {
            clientRequestId: randomUUID(),
            preorderItemId: created.id,
            quantity,
            customerName: name,
            customerPhone: phone,
            acceptTerms: true,
            observedUnitPriceMinor: 5_000_000,
            observedUnitShippingMinor: 500_000,
            observedPlanId: opened.plan.id,
          },
          { host: "unused.invalid", receiptSecret: SECRET, scope: f.scope },
          at,
        )
      const ada = await book("Ada", "08032220001", 2, now)
      const bisi = await book("Bisi", "08032220002", 1, now)
      const pay = (bookingId: string, amountMinor: string, at: Date) =>
        recordPreorderTransfer(
          db,
          {
            ...actor,
            bookingId,
            clientCommandId: `pay-${randomUUID()}`,
            amountMinor,
            receivedAt: at,
            moneyAccountId: f.bank.id,
          },
          at,
        )
      // Deposits: 50% of goods + fixed shipping. Ada verified first.
      expect(
        (await pay(ada.bookingId, "6000000", new Date(now.getTime() + 60_000)))
          .outcome,
      ).toBe("RECORDED")
      expect(
        (
          await pay(
            bisi.bookingId,
            "3000000",
            new Date(now.getTime() + 120_000),
          )
        ).outcome,
      ).toBe("RECORDED")

      // Nothing arrived yet: nothing converts.
      const before = await getPreorderConversionReview(db, {
        ...actor,
        itemId: created.id,
      })
      expect(before.receivedUnits).toBe(0)
      expect(before.bookings.map((b) => b.block)).toEqual([
        "NOT_ARRIVED",
        "NOT_ARRIVED",
      ])

      // Partial arrival: 2 of 3 units. First verified (Ada, 2) fits; Bisi waits.
      await f.arrive(2)
      const review = await getPreorderConversionReview(db, {
        ...actor,
        itemId: created.id,
      })
      expect(review.bookings.map((b) => [b.reference, b.eligible])).toEqual([
        [ada.reference, true],
        [bisi.reference, false],
      ])
      const bankDebits = async () =>
        (
          await db.financeJournalLine.aggregate({
            where: { bookId: f.book.id, accountId: f.bank.id },
            _sum: { debitMinor: true, creditMinor: true },
          })
        )._sum
      const cashBefore = await bankDebits()
      const receiptsBefore = await db.customerLedgerReceipt.count({
        where: { entry: { tenantId: actor.tenantId } },
      })

      const scope = { ...actor, itemId: created.id }
      await expect(
        convertPreorderBookings(db, {
          ...scope,
          bookingIds: Array(201).fill(ada.bookingId),
        }),
      ).rejects.toMatchObject({ code: "INVALID" })
      await expect(
        convertPreorderBookings(db, {
          ...scope,
          bookingIds: [ada.bookingId, randomUUID()],
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" })
      const outOfOrder = await convertPreorderBookings(db, {
        ...scope,
        bookingIds: [bisi.bookingId],
      })
      expect(outOfOrder.results[0]).toMatchObject({
        outcome: "SKIPPED",
        message: "NOT_ARRIVED",
      })
      expect(outOfOrder.hasMore).toBe(true)
      const first = await convertPreorderBookings(db, {
        ...actor,
        itemId: created.id,
      })
      expect(first.hasMore).toBe(false)
      expect(first.results).toHaveLength(1)
      const converted = first.results[0]
      expect(converted).toMatchObject({
        bookingId: ada.bookingId,
        outcome: "CONVERTED",
        appliedMinor: "6000000",
      })
      const orderId = converted?.orderId as string
      const order = await db.commercialOrder.findUniqueOrThrow({
        where: { id: orderId },
      })
      // ₦50,000 × 2 + shipping ₦5,000 × 2; the deposit moved over as held credit.
      expect(order.totalMinor).toBe(11_000_000)
      expect(order.serviceChargeMinor).toBe(1_000_000)
      expect(order.amountPaidMinor).toBe(6_000_000)
      expect(first.review.bookings.map((b) => b.block)).toEqual(["NOT_ARRIVED"])

      // No second cash posting; no new receipts; the restriction is lifted.
      expect(await bankDebits()).toEqual(cashBefore)
      expect(
        await db.customerLedgerReceipt.count({
          where: { entry: { tenantId: actor.tenantId } },
        }),
      ).toBe(receiptsBefore)
      const adaPayment = await db.preorderPayment.findFirstOrThrow({
        where: { bookingId: ada.bookingId },
      })
      expect(adaPayment).toMatchObject({
        status: "APPLIED",
        appliedMinor: BigInt(6_000_000),
      })
      expect(
        await db.$transaction((tx) =>
          getCustomerFundsReservedInTransaction(tx, {
            accountId: adaPayment.ledgerAccountId,
          }),
        ),
      ).toBe(BigInt(0))

      // Exactly once: a retry reports it and makes no second Order.
      const retry = await convertPreorderBookings(db, {
        ...actor,
        itemId: created.id,
        bookingIds: [ada.bookingId],
      })
      expect(retry.results[0]).toMatchObject({
        outcome: "ALREADY_CONVERTED",
        orderId,
      })
      expect(
        await db.commercialOrder.count({ where: { tenantId: actor.tenantId } }),
      ).toBe(1)
      const skipped = await convertPreorderBookings(db, {
        ...actor,
        itemId: created.id,
        bookingIds: [bisi.bookingId],
      })
      expect(skipped.results[0]).toMatchObject({
        outcome: "SKIPPED",
        message: "NOT_ARRIVED",
      })

      // The booking follows its Order (buyer page and merchant view).
      const page = await getStorefrontPreorderBooking(db, {
        host: "unused.invalid",
        token: ada.token,
        scope: f.scope,
      })
      expect(page).toMatchObject({
        status: "CONVERTED",
        totalMinor: 11_000_000,
        paidMinor: 6_000_000,
        balanceMinor: 5_000_000,
        order: { orderNumber: order.orderNumber, stage: "confirmed" },
        bank: { accountNumber: "0123456789" },
        canCancel: false,
      })
      const view = await getPreorderBooking(db, {
        ...actor,
        bookingId: ada.bookingId,
      })
      expect(view.order).toMatchObject({ orderId, balanceMinor: "5000000" })

      // Dispatch gate: refused with a balance, allowed once fully paid.
      await expect(
        db.$transaction((tx) => assertPreorderOrderDispatchable(tx, order)),
      ).rejects.toMatchObject({ code: "INVALID_ORDER" })
      await expect(
        db.$transaction((tx) =>
          assertPreorderOrderDispatchable(tx, {
            ...order,
            amountPaidMinor: order.totalMinor,
          }),
        ),
      ).resolves.toBeUndefined()

      // The rest arrives: Bisi converts.
      await f.arrive(3)
      const second = await convertPreorderBookings(db, {
        ...actor,
        itemId: created.id,
      })
      expect(second.results).toMatchObject([
        { bookingId: bisi.bookingId, outcome: "CONVERTED" },
      ])
      expect(second.review.convertedUnits).toBe(3)
      expect(
        await db.commercialOrder.count({ where: { tenantId: actor.tenantId } }),
      ).toBe(2)
    } finally {
      await f.cleanup()
    }
  })
})
