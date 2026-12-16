import { expect, setDefaultTimeout, test } from "bun:test"
import { randomUUID } from "node:crypto"
import { describeWithServiceCommerceDatabase } from "../acceptance/service-commerce/database"
import { ensureCustomerLedgerAccount } from "../customer-ledger/accounts"
import { applyCustomerLedgerCredit } from "../customer-ledger/allocations"
import { getCustomerFundsReservedInTransaction } from "../customer-ledger/funds-reservations"
import { recordCustomerLedgerOpening } from "../customer-ledger/opening"
import { recordCustomerLedgerReceipt } from "../customer-ledger/receipts"
import { refundCustomerLedgerCredit } from "../customer-ledger/refunds"
import { createFinanceBook } from "../finance/accounts"
import { createFinanceShipment } from "../finance/shipments"
import { createFinanceSupplier } from "../finance/supplier-writes"
import { PreorderError } from "./errors"
import { createPreorderItem, getPreorderItem, openPreorderItem } from "./items"
import {
  cancelPreorderBooking,
  listPreorderBookings,
  recordPreorderRefund,
  recordPreorderTransfer,
} from "./money"
import {
  type PreorderStorefrontScope,
  cancelStorefrontPreorderBooking,
  createStorefrontPreorderBooking,
  getStorefrontPreorderBooking,
  getStorefrontPreorderFacts,
} from "./public"

setDefaultTimeout(300_000)

const SECRET = "preorder-integration-receipt-secret-0123456789"
const HOUR = 3_600_000
const DAY = 24 * HOUR

function isoDate(value: Date) {
  return value.toISOString().slice(0, 10)
}

/** Private tenant, two Stores, book, supplier, public product and shipment. */
async function preorderFixture() {
  const { prisma: db } = await import("../../client")
  const suffix = randomUUID()
  let tenantId: string | undefined
  let bookId: string | undefined
  const user = await db.user.create({
    data: {
      email: `preorder-${suffix}@example.invalid`,
      name: "Preorder acceptance",
    },
  })

  async function cleanup() {
    await db.$transaction(
      async (tx) => {
        if (tenantId) {
          await tx.preorderTransferReview.deleteMany({ where: { tenantId } })
          await tx.preorderShipmentUpdate.deleteMany({ where: { tenantId } })
          await tx.preorderPayment.deleteMany({ where: { tenantId } })
          await tx.preorderBooking.deleteMany({ where: { tenantId } })
          await tx.preorderItem.updateMany({
            where: { tenantId },
            data: { currentPlanId: null },
          })
          await tx.preorderPaymentPlan.deleteMany({ where: { tenantId } })
          await tx.preorderItem.deleteMany({ where: { tenantId } })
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
          await tx.financeCommand.deleteMany({ where: { bookId } })
          await tx.financeJournalLine.deleteMany({ where: { bookId } })
          await tx.financeJournalEntry.deleteMany({ where: { bookId } })
          await tx.financeAccount.deleteMany({ where: { bookId } })
          await tx.financeBook.deleteMany({ where: { id: bookId } })
        }
        if (tenantId) {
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
        slug: `preorder-${suffix}`,
        name: "Preorder acceptance",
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
    const [store, otherStore] = await Promise.all(
      ["main", "other"].map((key) =>
        db.store.create({
          data: {
            tenantId: tenant.id,
            slug: `preorder-${key}-${suffix}`,
            name: `Preorder ${key} store`,
            status: "ACTIVE",
          },
        }),
      ),
    )
    if (!store || !otherStore) throw new Error("Stores missing")
    const item = await db.catalogItem.create({
      data: {
        tenantId: tenant.id,
        slug: `preorder-${suffix}`,
        kind: "PRODUCT",
        status: "ACTIVE",
        name: "Ankara wrap dress",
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
      include: { variants: true },
    })
    const variant = item.variants[0]
    if (!variant) throw new Error("Variant missing")
    const offering = await db.sellableOffering.create({
      data: {
        tenantId: tenant.id,
        catalogItemId: item.id,
        variantId: variant.id,
        key: "default",
        kind: "PRODUCT_UNIT",
        status: "ACTIVE",
        name: "Ankara wrap dress",
        pricingPolicy: "FIXED",
        fixedPriceMinor: 5_000_000,
        currencyCode: "NGN",
        storeAvailability: {
          create: [
            { storeId: store.id, isAvailable: true },
            { storeId: otherStore.id, isAvailable: true },
          ],
        },
      },
    })
    const book = await createFinanceBook(db, {
      ...actor,
      startsAt: new Date("2026-01-01T00:00:00Z"),
    })
    bookId = book.id
    const bank = await db.financeAccount.update({
      where: { bookId_code: { bookId: book.id, code: "1100" } },
      data: {
        bankName: "Test Bank",
        bankAccountNumber: "0123456789",
        bankAccountHolder: "Preorder acceptance",
      },
    })
    const supplier = await createFinanceSupplier(db, {
      ...actor,
      bookId: book.id,
      clientCommandId: `preorder-supplier-${suffix}`,
      code: `PO-${suffix.slice(0, 8)}`,
      name: "Guangzhou agent",
    })
    const shipment = await createFinanceShipment(db, {
      ...actor,
      bookId: book.id,
      clientCommandId: `preorder-shipment-${suffix}`,
      supplierId: supplier.id,
      storeId: store.id,
      name: "December dresses",
      freightAmount: "200000",
      freightCurrencyCode: "NGN",
      rates: [],
      lines: [
        {
          description: "Ankara wrap dress",
          proposedName: "Ankara wrap dress",
          expectedQuantity: "3",
          sourceCurrencyCode: "NGN",
          sourceUnitPrice: "30000",
        },
      ],
    })
    const line = await db.financeShipmentLine.findFirstOrThrow({
      where: { shipmentId: shipment.id },
    })
    const scope = (id: string): PreorderStorefrontScope => ({
      tenantId: tenant.id,
      storeId: id,
      storefrontItems: null,
      countryCode: "NG",
      businessName: "Preorder acceptance",
    })
    return {
      db,
      actor,
      book,
      bank,
      store,
      item,
      offering,
      shipment,
      line,
      scope: scope(store.id),
      otherScope: scope(otherStore.id),
      cleanup,
    }
  } catch (error) {
    await cleanup()
    throw error
  }
}

describeWithServiceCommerceDatabase("group preorder bookings", () => {
  test("max race, holds, plan totals, idempotency, isolation and restricted advances", async () => {
    const f = await preorderFixture()
    try {
      const { db, actor } = f
      // Ledger postings can't be in the future, so the story starts 26 hours ago.
      const now = new Date(Date.now() - 26 * HOUR)
      const balanceDate = isoDate(new Date(now.getTime() + 10 * DAY))
      const created = await createPreorderItem(
        db,
        {
          ...actor,
          bookId: f.book.id,
          shipmentId: f.shipment.id,
          shipmentLineId: f.line.id,
          offeringId: f.offering.id,
          minUnits: 2,
          maxUnits: 3,
          commitDeadline: new Date(now.getTime() + 30 * DAY),
          paymentMode: "PAY_TO_BOOK",
          holdHours: 24,
          unitPriceMinor: "5000000",
          shippingMode: "FIXED",
          unitShippingMinor: "500000",
          termsText: "Deposit is refundable only if the shipment is cancelled.",
          bankAccountId: f.bank.id,
          plan: {
            kind: "PLAN",
            valueMode: "PERCENT",
            rows: [
              { dueKind: "AT_BOOKING", value: "30" },
              { dueKind: "DATE", dueDate: balanceDate },
            ],
          },
        },
        now,
      )
      expect(created.status).toBe("DRAFT")
      // A second item for the same line is refused.
      await expect(
        createPreorderItem(
          db,
          {
            ...actor,
            bookId: f.book.id,
            shipmentId: f.shipment.id,
            shipmentLineId: f.line.id,
            offeringId: f.offering.id,
            commitDeadline: new Date(now.getTime() + DAY),
            paymentMode: "PAY_TO_BOOK",
            unitPriceMinor: "100",
            shippingMode: "LATER",
            termsText: "x",
            plan: { kind: "FULL", valueMode: "PERCENT", rows: [] },
          },
          now,
        ),
      ).rejects.toBeInstanceOf(PreorderError)
      const opened = await openPreorderItem(
        db,
        { ...actor, itemId: created.id, expectedRevision: created.revision },
        now,
      )
      expect(opened.status).toBe("OPEN")

      const facts = await getStorefrontPreorderFacts(
        db,
        { host: "unused.invalid", itemId: f.item.id, scope: f.scope },
        now,
      )
      const fact = facts.items[0]
      expect(fact).toMatchObject({
        state: "GATHERING",
        minUnits: 2,
        confirmedUnits: 0,
        placesLeft: 3,
        unitPriceMinor: 5_000_000,
        unitShippingMinor: 500_000,
      })
      expect(JSON.stringify(facts)).not.toContain("maxUnits")
      if (!fact) throw new Error("No facts")
      const book = (
        name: string,
        phone: string,
        quantity: number,
        at = now,
        clientRequestId = randomUUID(),
      ) =>
        createStorefrontPreorderBooking(
          db,
          {
            clientRequestId,
            preorderItemId: fact.preorderItemId,
            quantity,
            customerName: name,
            customerPhone: phone,
            acceptTerms: true,
            observedUnitPriceMinor: fact.unitPriceMinor,
            observedUnitShippingMinor: fact.unitShippingMinor,
            observedPlanId: fact.plan.id,
          },
          { host: "unused.invalid", receiptSecret: SECRET, scope: f.scope },
          at,
        )

      // Race at the maximum: three buyers want 2 of 3 places at once.
      const race = await Promise.allSettled([
        book("Ada", "08031110001", 2),
        book("Bisi", "08031110002", 2),
        book("Chi", "08031110003", 2),
      ])
      const winners = race.filter((r) => r.status === "fulfilled")
      expect(winners).toHaveLength(1)
      for (const loser of race.filter((r) => r.status === "rejected"))
        expect((loser as PromiseRejectedResult).reason).toMatchObject({
          code: "FULLY_BOOKED",
        })
      const first = (
        winners[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof book>>>
      ).value
      expect(first.status).toBe("HELD")

      // Idempotent: the same submit returns the same booking.
      const requestId = randomUUID()
      const last = await book("Dayo", "08031110004", 1, now, requestId)
      const again = await book("Dayo", "08031110004", 1, now, requestId)
      expect(again).toMatchObject({ bookingId: last.bookingId, replayed: true })
      await expect(
        book("Dayo", "08031110004", 1, now, requestId).then(() =>
          book("Dayo changed", "08031110004", 1, now, requestId),
        ),
      ).rejects.toMatchObject({ code: "REPLAY_MISMATCH" })
      await expect(book("Efe", "08031110005", 1)).rejects.toMatchObject({
        code: "FULLY_BOOKED",
      })

      // Plan totals: (₦50,000 + ₦5,000) × 2 = ₦110,000; 30% deposit + fixed shipping now.
      const page = await getStorefrontPreorderBooking(
        db,
        { host: "unused.invalid", token: first.token, scope: f.scope },
        now,
      )
      expect(page).toMatchObject({
        quantity: 2,
        totalMinor: 11_000_000,
        balanceMinor: 11_000_000,
        status: "HELD",
        bank: { accountNumber: "0123456789" },
      })
      expect(page?.lines.map((l) => [l.kind, l.amountMinor])).toEqual([
        ["DEPOSIT", 3_000_000],
        ["SHIPPING", 1_000_000],
        ["BALANCE", 7_000_000],
      ])
      expect(page?.lines.reduce((s, l) => s + l.amountMinor, 0)).toBe(
        page?.totalMinor,
      )
      expect(JSON.stringify(page)).not.toContain("08031110004")
      expect(JSON.stringify(page)).not.toContain("Dayo")

      // Cross-store and unknown tokens read nothing.
      expect(
        await getStorefrontPreorderBooking(db, {
          host: "unused.invalid",
          token: first.token,
          scope: f.otherScope,
        }),
      ).toBeNull()
      expect(
        await getStorefrontPreorderBooking(db, {
          host: "unused.invalid",
          token: "A".repeat(43),
          scope: f.scope,
        }),
      ).toBeNull()

      // Lazy hold expiry: after 25 hours unpaid holds lapse and places return.
      const later = new Date(now.getTime() + 25 * HOUR)
      const scope = { ...actor, itemId: created.id }
      const sample = await db.preorderBooking.findUniqueOrThrow({
        where: { id: first.bookingId },
      })
      // Same timestamp across the page boundary. Force the original two
      // expired holds beyond the former 2,000-row cutoff.
      const prefix = randomUUID()
      await db.preorderBooking.createMany({
        data: Array.from({ length: 2001 }, (_, index) => ({
          ...sample,
          id: prefix + String(index).padStart(4, "0"),
          reference: prefix + index,
          clientRequestId: randomUUID(),
          receiptTokenDigest: randomUUID(),
          createdAt: new Date(now.getTime() + HOUR),
          status: "CANCELLED" as const,
        })),
      })
      const deep = await listPreorderBookings(
        db,
        { ...scope, cursor: `${prefix}0001`, limit: 1 },
        later,
      )
      expect(deep.nextCursor).toBe(`${prefix}0000`)
      const expired = await listPreorderBookings(
        db,
        { ...scope, status: ["EXPIRED"], cursor: `${prefix}0000` },
        later,
      )
      expect(expired.bookings.map((row) => row.id).sort()).toEqual(
        [first.bookingId, last.bookingId].sort(),
      )
      expect(expired.nextCursor).toBeNull()
      expect(
        (await listPreorderBookings(db, { ...scope, status: ["HELD"] }, later))
          .bookings,
      ).toHaveLength(0)
      await expect(
        listPreorderBookings(db, { ...scope, cursor: randomUUID() }, later),
      ).rejects.toMatchObject({ code: "INVALID" })
      await expect(
        listPreorderBookings(
          db,
          { ...scope, actorUserId: randomUUID() },
          later,
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" })
      await db.preorderBooking.deleteMany({
        where: {
          tenantId: actor.tenantId,
          itemId: created.id,
          id: { startsWith: prefix },
        },
      })
      await db.preorderShipmentUpdate.createMany({
        data: [
          {
            ...actor,
            shipmentId: f.shipment.id,
            stage: "IN_PRODUCTION",
            createdAt: now,
          },
          {
            ...actor,
            shipmentId: f.shipment.id,
            stage: "SHIPPED",
            createdAt: later,
            estimatedArrivalAt: later,
          },
        ],
      })
      const lapsed = await getStorefrontPreorderFacts(
        db,
        { host: "unused.invalid", itemId: f.item.id, scope: f.scope },
        later,
      )
      expect(lapsed.items[0]?.progress).toEqual({
        stage: "SHIPPED",
        updatedAt: later.toISOString(),
        estimatedArrivalAt: later.toISOString(),
      })
      expect(lapsed.items[0]?.placesLeft).toBe(3)
      const fresh = await book("Femi", "08031110006", 2, later)
      expect(fresh.status).toBe("HELD")
      const lastView = await getStorefrontPreorderBooking(
        db,
        { host: "unused.invalid", token: last.token, scope: f.scope },
        later,
      )
      expect(lastView?.status).toBe("EXPIRED")

      // A transfer for the lapsed booking goes to the review list.
      const lateTransfer = await recordPreorderTransfer(
        db,
        {
          ...actor,
          bookingId: last.bookingId,
          clientCommandId: `late-${randomUUID()}`,
          amountMinor: "1650000",
          receivedAt: later,
          moneyAccountId: f.bank.id,
        },
        later,
      )
      expect(lateTransfer.outcome).toBe("REVIEW")

      // Baseline: ordinary held credit with no preorder payments is not reserved.
      const plain = await db.customer.create({
        data: { tenantId: actor.tenantId, name: "Walk-in customer" },
      })
      const plainAccount = await ensureCustomerLedgerAccount(db, {
        ...actor,
        customerId: plain.id,
        currencyCode: "NGN",
      })
      await recordCustomerLedgerReceipt(db, {
        ...actor,
        bookId: f.book.id,
        accountId: plainAccount.id,
        moneyAccountId: f.bank.id,
        method: "BANK_TRANSFER",
        amountMinor: "2500",
        description: "Ordinary advance",
        clientCommandId: `plain-${randomUUID()}`,
      })
      expect(
        await db.$transaction((tx) =>
          getCustomerFundsReservedInTransaction(tx, {
            accountId: plainAccount.id,
          }),
        ),
      ).toBe(BigInt(0))

      // Deposit for Femi: restricted advance, booking becomes active.
      const command = `deposit-${randomUUID()}`
      const transfer = {
        ...actor,
        bookingId: fresh.bookingId,
        clientCommandId: command,
        amountMinor: "4000000",
        receivedAt: later,
        moneyAccountId: f.bank.id,
        reference: `TRF-${command}`,
      }
      const recorded = await recordPreorderTransfer(db, transfer, later)
      expect(recorded.outcome).toBe("RECORDED")
      if (recorded.outcome !== "RECORDED") throw new Error("not recorded")
      expect(recorded.booking.status).toBe("ACTIVE")
      expect(recorded.booking.money.paidMinor).toBe("4000000")
      const replay = await recordPreorderTransfer(db, transfer, later)
      expect(replay).toMatchObject({ outcome: "RECORDED", replayed: true })
      const duplicate = await recordPreorderTransfer(
        db,
        { ...transfer, clientCommandId: `dup-${randomUUID()}` },
        later,
      )
      expect(duplicate.outcome).toBe("DUPLICATE")
      await expect(
        recordPreorderTransfer(
          db,
          {
            ...transfer,
            clientCommandId: `over-${randomUUID()}`,
            reference: null,
            amountMinor: "999999999",
          },
          later,
        ),
      ).rejects.toMatchObject({ code: "INVALID" })

      // Advance restriction: the credit is reserved and can't be refunded elsewhere.
      const payment = await db.preorderPayment.findFirstOrThrow({
        where: { bookingId: fresh.bookingId },
      })
      const reserved = await db.$transaction((tx) =>
        getCustomerFundsReservedInTransaction(tx, {
          accountId: payment.ledgerAccountId,
        }),
      )
      expect(reserved).toBe(BigInt(4_000_000))
      const account = await db.customerLedgerAccount.findUniqueOrThrow({
        where: { id: payment.ledgerAccountId },
      })
      await expect(
        refundCustomerLedgerCredit(db, {
          ...actor,
          bookId: f.book.id,
          accountId: account.id,
          clientCommandId: `outside-${randomUUID()}`,
          expectedRevision: account.revision.toString(),
          creditEntryId: payment.creditEntryId,
          amountMinor: "1000",
          moneyAccountId: f.bank.id,
          method: "BANK_TRANSFER",
          reason: "Not allowed outside the preorder",
          effectiveAt: later,
        }),
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: expect.stringContaining("reserved"),
      })
      // ...nor applied to another charge on the same customer account.
      const debt = await recordCustomerLedgerOpening(db, {
        ...actor,
        bookId: f.book.id,
        accountId: account.id,
        clientCommandId: `debt-${randomUUID()}`,
        direction: "DEBT",
        amountMinor: "100000",
        reason: "Unrelated earlier debt",
      })
      const debtAccount = await db.customerLedgerAccount.findUniqueOrThrow({
        where: { id: account.id },
      })
      await expect(
        applyCustomerLedgerCredit(db, {
          ...actor,
          bookId: f.book.id,
          accountId: account.id,
          clientCommandId: `apply-${randomUUID()}`,
          expectedRevision: debtAccount.revision.toString(),
          creditEntryId: payment.creditEntryId,
          chargeEntryId: debt.id,
          amountMinor: "1000",
        }),
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: expect.stringContaining("reserved"),
      })

      // Minimum counts verified units only: 2 active of minimum 2 → Confirmed.
      const item = await getPreorderItem(
        db,
        { ...actor, itemId: created.id },
        later,
      )
      expect(item.quota).toMatchObject({
        state: "CONFIRMED",
        confirmedUnits: 2,
      })
      expect(item.money.verifiedMinor).toBe("4000000")

      // Overdue: past the balance date plus 3 grace days.
      const overdueAt = new Date(now.getTime() + 15 * DAY)
      const overdue = await listPreorderBookings(
        db,
        { ...actor, itemId: created.id, overdueOnly: true },
        overdueAt,
      )
      expect(overdue.bookings.map((b) => b.id)).toEqual([fresh.bookingId])

      // Buyer can't cancel once paid; merchant cancel → refund pending → refunded.
      await expect(
        cancelStorefrontPreorderBooking(
          db,
          {
            host: "unused.invalid",
            token: fresh.token,
            request: { expectedRevision: recorded.booking.revision },
            scope: f.scope,
          },
          later,
        ),
      ).rejects.toMatchObject({ code: "STALE" })
      const cancelled = await cancelPreorderBooking(
        db,
        {
          ...actor,
          bookingId: fresh.bookingId,
          expectedRevision: recorded.booking.revision,
          reason: "Buyer changed their mind",
        },
        later,
      )
      expect(cancelled.status).toBe("REFUND_PENDING")
      const refunded = await recordPreorderRefund(
        db,
        {
          ...actor,
          bookingId: fresh.bookingId,
          clientCommandId: `refund-${randomUUID()}`,
          moneyAccountId: f.bank.id,
          effectiveAt: later,
        },
        later,
      )
      expect(refunded.status).toBe("REFUNDED")
      const after = await db.$transaction((tx) =>
        getCustomerFundsReservedInTransaction(tx, {
          accountId: payment.ledgerAccountId,
        }),
      )
      expect(after).toBe(BigInt(0))
    } finally {
      await f.cleanup()
    }
  })
})
