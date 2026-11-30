import { expect, test } from "bun:test"
import { randomUUID } from "node:crypto"
import { describeWithServiceCommerceDatabase } from "../acceptance/service-commerce/database"
import { createFinanceBook } from "../finance/accounts"
import { getFinanceAccountBalances } from "../finance/reads"
import { releaseCustomerLedgerAllocation } from "./allocation-releases"
import { applyCustomerLedgerCredit } from "./allocations"
import { createCustomerWithOpening } from "./customer-opening"
import { getCustomerLedgerStatement } from "./reads"
import { recordCustomerLedgerReceipt } from "./receipts"

/**
 * Money correctness under concurrency: double-submitted forms replay instead
 * of duplicating or failing, parallel postings get unique contiguous
 * sequences, and the customer ledger always agrees with the finance book.
 */
describeWithServiceCommerceDatabase("customer ledger concurrency", () => {
  test("double submits replay, parallel postings serialize and the ledger matches the book", async () => {
    const { prisma: db } = await import("../../client")
    const runId = randomUUID()
    const owner = await db.user.create({
      data: {
        name: "Ledger concurrency QA",
        email: `ledger-concurrency-${runId}@example.invalid`,
      },
    })
    let tenantId: string | undefined
    let bookId: string | undefined
    try {
      const tenant = await db.tenant.create({
        data: {
          name: "Ledger concurrency QA",
          slug: `ledger-concurrency-${runId}`,
          type: "MERCHANT",
          enabledModes: ["MERCHANT"],
          dataClassification: "QA",
          users: {
            create: { userId: owner.id, role: "OWNER", status: "ACTIVE" },
          },
        },
      })
      tenantId = tenant.id
      const actor = { tenantId, actorUserId: owner.id }
      const book = await createFinanceBook(db, {
        ...actor,
        startsAt: new Date("2026-01-01"),
      })
      bookId = book.id

      // 1. Add customer with a starting balance, tapped twice at once.
      const create = {
        ...actor,
        bookId,
        clientCommandId: `create-${runId}`,
        customer: { name: "Double Tap", phone: "0803 555 0101" },
        opening: {
          direction: "DEBT" as const,
          amountMinor: "100000",
          reason: "Owed from the old notebook",
        },
      }
      const creates = await Promise.allSettled([
        createCustomerWithOpening(db, create),
        createCustomerWithOpening(db, create),
      ])
      const createdRows = creates.map((row) => {
        if (row.status !== "fulfilled") throw row.reason
        return row.value
      })
      expect(new Set(createdRows.map((row) => row.customerId)).size).toBe(1)
      expect(new Set(createdRows.map((row) => row.entryId)).size).toBe(1)
      expect(createdRows.map((row) => row.replayed).sort()).toEqual([
        false,
        true,
      ])
      expect(
        await db.customer.count({ where: { tenantId, name: "Double Tap" } }),
      ).toBe(1)
      const [{ accountId, entryId: debtEntryId }] = createdRows as [
        (typeof createdRows)[number],
      ]

      const balances = await getFinanceAccountBalances(db, {
        ...actor,
        bookId,
      })
      const cash = balances.accounts.find((row) => row.purpose === "CASH")
      if (!cash) throw new Error("Missing cash account")
      const receipt = {
        ...actor,
        bookId,
        accountId,
        moneyAccountId: cash.id,
        amountMinor: "20000",
        method: "CASH" as const,
        description: "Part payment",
      }

      // 2. One receipt submitted three times at once is saved once.
      const sameCommand = await Promise.all(
        [1, 2, 3].map(() =>
          recordCustomerLedgerReceipt(db, {
            ...receipt,
            clientCommandId: `receipt-once-${runId}`,
          }),
        ),
      )
      expect(new Set(sameCommand.map((row) => row.id)).size).toBe(1)

      // 3. Different receipts at once all post, with unique contiguous sequences.
      await Promise.all(
        [1, 2, 3, 4].map((index) =>
          recordCustomerLedgerReceipt(db, {
            ...receipt,
            clientCommandId: `receipt-${index}-${runId}`,
            amountMinor: String(index * 1000),
          }),
        ),
      )
      const entries = await db.customerLedgerEntry.findMany({
        where: { accountId },
        orderBy: { sequence: "asc" },
        select: { id: true, sequence: true, side: true, amountMinor: true },
      })
      expect(entries.map((row) => Number(row.sequence))).toEqual([
        1, 2, 3, 4, 5, 6,
      ])
      expect(
        await db.customerLedgerReceipt.count({ where: { accountId } }),
      ).toBe(5)
      const credits = entries.filter((row) => row.side === "CREDIT")
      expect(
        credits.reduce((sum, row) => sum + row.amountMinor, BigInt(0)),
      ).toBe(BigInt(30000))

      // 4. Apply and release race on the same reviewed revision: one wins.
      const firstCredit = credits[0]
      if (!firstCredit) throw new Error("Missing receipt entry")
      const applied = await applyCustomerLedgerCredit(db, {
        ...actor,
        bookId,
        accountId,
        clientCommandId: `apply-${runId}`,
        expectedRevision: "6",
        creditEntryId: firstCredit.id,
        chargeEntryId: debtEntryId,
        amountMinor: "20000",
      })
      const raced = await Promise.allSettled([
        releaseCustomerLedgerAllocation(db, {
          ...actor,
          bookId,
          accountId,
          clientCommandId: `release-${runId}`,
          expectedRevision: "7",
          allocationId: applied.id,
          amountMinor: "5000",
          reason: "Applied too much by mistake",
        }),
        applyCustomerLedgerCredit(db, {
          ...actor,
          bookId,
          accountId,
          clientCommandId: `apply-again-${runId}`,
          expectedRevision: "7",
          creditEntryId: credits[1]?.id ?? "",
          chargeEntryId: debtEntryId,
          amountMinor: "1000",
        }),
      ])
      expect(raced.filter((row) => row.status === "fulfilled")).toHaveLength(1)
      const loser = raced.find((row) => row.status === "rejected")
      expect(loser?.status === "rejected" && loser.reason).toMatchObject({
        code: "CONFLICT",
      })

      // 5. Over-allocation is refused: more than the credit or the charge holds.
      const spare = credits[2]
      if (!spare) throw new Error("Missing spare receipt entry")
      const account = await db.customerLedgerAccount.findUniqueOrThrow({
        where: { id: accountId },
      })
      await expect(
        applyCustomerLedgerCredit(db, {
          ...actor,
          bookId,
          accountId,
          clientCommandId: `over-credit-${runId}`,
          expectedRevision: account.revision.toString(),
          creditEntryId: spare.id,
          chargeEntryId: debtEntryId,
          amountMinor: (spare.amountMinor + BigInt(1)).toString(),
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" })

      // 6. The statement and the finance book agree to the kobo.
      const statement = await getCustomerLedgerStatement(db, {
        ...actor,
        accountId,
      })
      const after = await getFinanceAccountBalances(db, { ...actor, bookId })
      const balance = (purpose: string) =>
        after.accounts.find((row) => row.purpose === purpose)?.balanceMinor
      expect(balance("RECEIVABLE")).toBe(statement.totals.outstandingDebtMinor)
      expect(balance("CUSTOMER_ADVANCE")).toBe(
        statement.totals.availableCreditMinor,
      )
      expect(balance("CASH")).toBe("30000")
      expect(balance("SALES")).toBe("0")
      expect(statement.totals.netBalanceMinor).toBe("70000")
    } finally {
      if (tenantId)
        await db.$transaction(
          async (tx) => {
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
            await tx.customer.deleteMany({ where: { tenantId } })
            if (bookId) {
              await tx.financeCommand.deleteMany({ where: { bookId } })
              await tx.financeJournalLine.deleteMany({ where: { bookId } })
              await tx.financeJournalEntry.deleteMany({ where: { bookId } })
              await tx.financeAccount.deleteMany({ where: { bookId } })
              await tx.financeBook.delete({ where: { id: bookId } })
            }
            await tx.tenant.delete({ where: { id: tenantId } })
          },
          { maxWait: 10_000, timeout: 30_000 },
        )
      await db.user.delete({ where: { id: owner.id } })
    }
  }, 240_000)
})
