import { expect, test } from "bun:test"
import type { Prisma } from "../../../generated/prisma/client"
import { withFinanceAdmission } from "../fixtures/finance-admission.fixture"
import {
  getFinancePurchasePaymentReview,
  getFinancePurchasePaymentReversalReview,
  getFinanceSupplierAllocationReview,
  getFinanceSupplierAllocationReleaseReview,
} from "./purchase-settlements"
const date = new Date("2026-10-05T12:00:00.123Z")
const base = {
  tenantId: "tenant",
  actorUserId: "owner",
  bookId: "book",
  billId: "bill",
  amountMinor: "250",
  effectiveAt: date,
  description: "Partial settlement",
}
function fixture(
  o: {
    missingPayment?: boolean
    reversedPayment?: boolean
    reversedPaymentJournal?: boolean
    malformedPayment?: boolean
    wrongPaymentActor?: boolean
    wrongPaymentSupplier?: boolean
    wrongPaymentAccount?: boolean
    archivedPaymentAccount?: boolean
    insufficientPaid?: boolean
    denied?: boolean
    missingBook?: boolean
    closed?: boolean
    missingBill?: boolean
    voided?: boolean
    corrected?: boolean
    malformedBill?: boolean
    paid?: boolean
    money?: boolean
    missingAdvance?: boolean
    malformedAdvance?: boolean
    wrongSupplier?: boolean
    latestBill?: boolean
    latestAdvance?: boolean
    archivedControl?: boolean
    missingAllocation?: boolean
    malformedAllocation?: boolean
    reversedAllocation?: boolean
    exhaustedAllocation?: boolean
    allocationSupplier?: boolean
    allocationAfter?: boolean
  } = {},
) {
  const at = new Date("2026-10-01"),
    advanceAt = new Date("2026-10-02")
  const line = (
    accountId: string,
    debitMinor: bigint,
    creditMinor: bigint,
  ) => ({ accountId, debitMinor, creditMinor })
  const journal = {
    id: "journal",
    sourceKind: "PURCHASE_BILL",
    sourceId: "bill",
    actorUserId: "owner",
    effectiveAt: at,
    description: "Goods",
    storeId: "store",
    reversalOfId: null,
    reversal: o.corrected ? { id: "reversal" } : null,
    lines: [
      line("inventory", 1000n, 0n),
      line("payable", 0n, o.malformedBill ? 999n : 1000n),
    ],
  }
  const billEntry = {
    id: "bill-entry",
    side: "CREDIT",
    kind: "PURCHASE_BILL",
    amountMinor: 1000n,
    billId: "bill",
    supplierId: "supplier",
    actorUserId: "owner",
    effectiveAt: at,
    description: "Goods",
    paymentId: null,
    moneyAccountId: null,
    reversalOfId: null,
    journalEntry: journal,
  }
  const advance = {
    id: "advance-entry",
    kind: "ADVANCE",
    bookId: "book",
    supplierId: o.wrongSupplier ? "other" : "supplier",
    side: "DEBIT",
    amountMinor: 700n,
    actorUserId: "owner",
    effectiveAt: advanceAt,
    description: "Paid advance",
    moneyAccountId: "cash",
    reversalOfId: null,
    reversals: [],
    journalEntry: {
      sourceKind: "SUPPLIER_ADVANCE",
      sourceId: "advance-entry",
      actorUserId: "owner",
      effectiveAt: advanceAt,
      description: "Paid advance",
      reversalOfId: null,
      reversal: null,
      lines: [
        line("advance", 700n, 0n),
        line("cash", 0n, o.malformedAdvance ? 699n : 700n),
      ],
    },
  }
  return withFinanceAdmission({
    $queryRaw: async () => [],
    membership: {
      findFirst: async () => (o.denied ? null : { tenant: { isActive: true } }),
    },
    financeBook: {
      findFirst: async (a: unknown) => {
        expect(a).toMatchObject({ where: { id: "book", tenantId: "tenant" } })
        return o.missingBook
          ? null
          : {
              id: "book",
              currencyCode: "NGN",
              startsAt: new Date("2026-01-01"),
              closedThrough: o.closed ? new Date("2026-10-06") : null,
            }
      },
      findUniqueOrThrow: async () => ({ startsAt: new Date("2026-01-01") }),
    },
    financeBill: {
      findFirst: async (a: unknown) => {
        expect(a).toMatchObject({
          where: {
            id: "bill",
            bookId: "book",
            kind: "PURCHASE",
            supplierId: { not: null },
          },
        })
        return o.missingBill
          ? null
          : {
              id: "bill",
              bookId: "book",
              supplierId: "supplier",
              actorUserId: "owner",
              storeId: "store",
              voidedAt: o.voided ? date : null,
              incurredAt: at,
              dueAt: null,
              description: "Goods",
              totalMinor: 1000n,
              paidMinor: o.insufficientPaid ? 25n : o.paid ? 1000n : 100n,
              recognitionEvent: null,
              lines: [
                {
                  accountId: "inventory",
                  amountMinor: 1000n,
                  purchaseReceipt: { id: "receipt" },
                },
              ],
              supplierEntries: [billEntry],
            }
      },
    },
    financeBillPayment: {
      findFirst: async (a: unknown) => {
        expect(a).toMatchObject({ where: { id: "payment", bookId: "book" } })
        const paymentAt = new Date("2026-10-03T12:00:00.123Z")
        return o.missingPayment
          ? null
          : {
              id: "payment",
              bookId: "book",
              billId: "bill",
              accountId: "cash",
              amountMinor: 50n,
              actorUserId: "owner",
              effectiveAt: paymentAt,
              reference: "ORIGINAL",
              reversedAt: o.reversedPayment ? date : null,
              account: {
                id: "cash",
                name: "Shop cash",
                kind: "ASSET",
                purpose: o.wrongPaymentAccount ? "INVENTORY" : "CASH",
                archivedAt: o.archivedPaymentAccount ? date : null,
              },
              bill: {
                id: "bill",
                kind: "PURCHASE",
                supplierId: "supplier",
                storeId: "store",
                paidMinor: o.insufficientPaid ? 25n : 100n,
              },
              supplierEntry: {
                id: "payment-entry",
                kind: "PURCHASE_PAYMENT",
                side: "DEBIT",
                bookId: "book",
                supplierId: o.wrongPaymentSupplier ? "other" : "supplier",
                billId: "bill",
                paymentId: "payment",
                amountMinor: 50n,
                moneyAccountId: "cash",
                actorUserId: "owner",
                effectiveAt: paymentAt,
                description: "Paid invoice",
                reversals: [],
                journalEntry: {
                  id: "payment-journal",
                  sourceKind: "PURCHASE_PAYMENT",
                  sourceId: "payment",
                  actorUserId: o.wrongPaymentActor ? "other" : "owner",
                  effectiveAt: paymentAt,
                  description: "Paid invoice",
                  storeId: "store",
                  reversalOfId: null,
                  reversal: o.reversedPaymentJournal
                    ? { id: "reversal" }
                    : null,
                  lines: [
                    line("payable", 50n, 0n),
                    line("cash", 0n, o.malformedPayment ? 49n : 50n),
                  ],
                },
              },
            }
      },
    },
    financeSupplierAccount: {
      findFirstOrThrow: async (a: unknown) => {
        expect(a).toMatchObject({ where: { id: "supplier", bookId: "book" } })
        return { id: "supplier", name: "Recorded supplier", code: "SUP" }
      },
    },
    financeSupplierEntry: {
      aggregate: async (a: unknown) => {
        expect(a).toMatchObject({ where: { bookId: "book", billId: "bill" } })
        return {
          _max: {
            effectiveAt: o.latestBill
              ? new Date("2026-10-06")
              : new Date("2026-10-03"),
          },
        }
      },
      findFirst: async (a: unknown) => {
        expect(a).toMatchObject({
          where: {
            bookId: "book",
            id: "advance-entry",
            reversalOfId: null,
            reversals: { none: {} },
          },
        })
        return o.missingAdvance ? null : advance
      },
    },
    financeSupplierAllocation: {
      findFirst: async (a: unknown) => {
        expect(a).toMatchObject({ where: { id: "allocation", bookId: "book" } })
        const allocationAt = new Date(
          o.allocationAfter ? "2026-10-06" : "2026-10-03",
        )
        return o.missingAllocation
          ? null
          : {
              id: "allocation",
              billId: "bill",
              supplierId: o.allocationSupplier ? "other" : "supplier",
              advanceEntryId: "advance-entry",
              amountMinor: 200n,
              actorUserId: "owner",
              effectiveAt: allocationAt,
              supplierEntry: {
                id: "allocation-entry",
                journalEntryId: "allocation-journal",
                kind: "ADVANCE_ALLOCATION",
                side: "DEBIT",
                billId: "bill",
                paymentId: null,
                moneyAccountId: null,
                supplierId: "supplier",
                amountMinor: 200n,
                actorUserId: "owner",
                effectiveAt: allocationAt,
                description: "Applied advance",
                journalEntry: {
                  id: "allocation-journal",
                  sourceKind: "SUPPLIER_ADVANCE_ALLOCATION",
                  sourceId: "allocation",
                  actorUserId: "owner",
                  effectiveAt: allocationAt,
                  description: "Applied advance",
                  reversalOfId: null,
                  reversal: o.reversedAllocation ? { id: "reversal" } : null,
                  storeId: "store",
                  lines: [
                    line("payable", o.malformedAllocation ? 199n : 200n, 0n),
                    line("advance", 0n, 200n),
                  ],
                },
              },
            }
      },
      aggregate: async (a: unknown) => {
        expect(a).toMatchObject({
          where: { bookId: "book", advanceEntryId: "advance-entry" },
        })
        return {
          _sum: { amountMinor: 200n },
          _max: {
            effectiveAt: o.latestAdvance
              ? new Date("2026-10-06")
              : new Date("2026-10-03"),
          },
        }
      },
    },
    financeSupplierAllocationRelease: {
      aggregate: async (a: unknown) => {
        const direct = (a as { where: { allocationId?: string } }).where
          .allocationId
        expect(a).toMatchObject({
          where: direct
            ? { bookId: "book", allocationId: "allocation" }
            : {
                bookId: "book",
                allocation: { advanceEntryId: "advance-entry" },
              },
        })
        return {
          _sum: { amountMinor: o.exhaustedAllocation ? 200n : 50n },
          _max: { effectiveAt: new Date("2026-10-04") },
        }
      },
    },
    financeAccount: {
      findUnique: async (a: {
        where: { bookId_code: { bookId: string; code: string } }
      }) => {
        expect(a.where.bookId_code.bookId).toBe("book")
        const code = a.where.bookId_code.code
        return {
          id:
            code === "1300"
              ? "inventory"
              : code === "2000"
                ? "payable"
                : code === "1250"
                  ? "advance"
                  : "equity",
          name: code === "2000" ? "Supplier payable" : "Supplier advance",
          kind:
            code === "2000"
              ? "LIABILITY"
              : code === "3900"
                ? "EQUITY"
                : "ASSET",
          purpose:
            code === "1300"
              ? "INVENTORY"
              : code === "2000"
                ? "PAYABLE"
                : code === "1250"
                  ? "SUPPLIER_ADVANCE"
                  : "OPENING_EQUITY",
          archivedAt: o.archivedControl ? date : null,
        }
      },
      findFirst: async (a: unknown) => {
        expect(a).toMatchObject({
          where: { id: "cash", bookId: "book", archivedAt: null },
        })
        return o.money
          ? null
          : { id: "cash", name: "Shop cash", purpose: "CASH" }
      },
    },
  } as unknown as Prisma.TransactionClient)
}
test("purchase payment review settles an exact existing source partially without another purchase", async () => {
  expect(
    await getFinancePurchasePaymentReview(fixture(), {
      ...base,
      moneyAccountId: "cash",
      reference: " PARTIAL ",
    }),
  ).toMatchObject({
    supplierName: "Recorded supplier",
    totalMinor: "1000",
    paidBeforeMinor: "100",
    paidAfterMinor: "350",
    outstandingBeforeMinor: "900",
    outstandingAfterMinor: "650",
    moneyAccountName: "Shop cash",
    reference: "PARTIAL",
    effectiveAt: date.toISOString(),
    moneyTransfer: "NOT_PERFORMED",
  })
})
test("purchase payment refuses wrong source, overpayment, authority, cutoff and chronology", async () => {
  for (const o of [
    { denied: true },
    { missingBook: true },
    { closed: true },
    { missingBill: true },
    { voided: true },
    { corrected: true },
    { malformedBill: true },
    { paid: true },
    { money: true },
    { latestBill: true },
    { archivedControl: true },
  ])
    await expect(
      getFinancePurchasePaymentReview(fixture(o), {
        ...base,
        moneyAccountId: "cash",
      }),
    ).rejects.toBeDefined()
  for (const p of [
    { amountMinor: "901" },
    { amountMinor: "0" },
    { effectiveAt: new Date("2026-09-30") },
    { effectiveAt: new Date("invalid") },
    { reference: "x".repeat(161) },
  ])
    await expect(
      getFinancePurchasePaymentReview(fixture(), {
        ...base,
        moneyAccountId: "cash",
        ...p,
      }),
    ).rejects.toBeDefined()
})
test("allocation review uses net unreleased original advance and separate invoice remaining amounts", async () => {
  expect(
    await getFinanceSupplierAllocationReview(fixture(), {
      ...base,
      advanceEntryId: "advance-entry",
    }),
  ).toMatchObject({
    advanceOriginalMinor: "700",
    advanceBeforeMinor: "550",
    advanceAfterMinor: "300",
    paidBeforeMinor: "100",
    paidAfterMinor: "350",
    outstandingBeforeMinor: "900",
    outstandingAfterMinor: "650",
    amountMinor: "250",
    effect: "APPLY_EXISTING_SUPPLIER_ADVANCE",
    moneyTransfer: "NOT_PERFORMED",
  })
})
test("allocation refuses missing or changed advance, different supplier, net over-allocation and chronology", async () => {
  for (const o of [
    { denied: true },
    { closed: true },
    { malformedBill: true },
    { missingAdvance: true },
    { malformedAdvance: true },
    { wrongSupplier: true },
    { latestBill: true },
    { latestAdvance: true },
    { paid: true },
  ])
    await expect(
      getFinanceSupplierAllocationReview(fixture(o), {
        ...base,
        advanceEntryId: "advance-entry",
      }),
    ).rejects.toBeDefined()
  for (const p of [
    { amountMinor: "551" },
    { amountMinor: "0" },
    { effectiveAt: new Date("2026-10-01") },
    { description: " " },
  ])
    await expect(
      getFinanceSupplierAllocationReview(fixture(), {
        ...base,
        advanceEntryId: "advance-entry",
        ...p,
      }),
    ).rejects.toBeDefined()
})

const release = {
  tenantId: "tenant",
  actorUserId: "owner",
  bookId: "book",
  allocationId: "allocation",
  amountMinor: "50",
  effectiveAt: date,
  reason: " Restore part of original allocation ",
}
test("partial allocation release restores the original advance and payable, retaining original proof", async () => {
  expect(
    await getFinanceSupplierAllocationReleaseReview(fixture(), release),
  ).toMatchObject({
    allocationId: "allocation",
    allocationOriginalMinor: "200",
    allocationRemainingBeforeMinor: "150",
    allocationRemainingAfterMinor: "100",
    allocationJournalId: "allocation-journal",
    billId: "bill",
    advanceEntryId: "advance-entry",
    advanceOriginalMinor: "700",
    advanceBeforeMinor: "550",
    advanceAfterMinor: "600",
    paidBeforeMinor: "100",
    paidAfterMinor: "50",
    outstandingBeforeMinor: "900",
    outstandingAfterMinor: "950",
    amountMinor: "50",
    reason: "Restore part of original allocation",
    effectiveAt: date.toISOString(),
    effect: "RELEASE_EXISTING_SUPPLIER_ALLOCATION",
    moneyTransfer: "NOT_PERFORMED",
  })
})
test("release review refuses invalid original allocation, source, period, authority, amount and chronology", async () => {
  for (const o of [
    { denied: true },
    { missingBook: true },
    { closed: true },
    { missingAllocation: true },
    { malformedAllocation: true },
    { reversedAllocation: true },
    { exhaustedAllocation: true },
    { allocationSupplier: true },
    { allocationAfter: true },
    { missingBill: true },
    { voided: true },
    { corrected: true },
    { malformedBill: true },
    { missingAdvance: true },
    { malformedAdvance: true },
    { wrongSupplier: true },
    { latestBill: true },
    { latestAdvance: true },
    { archivedControl: true },
  ])
    await expect(
      getFinanceSupplierAllocationReleaseReview(fixture(o), release),
    ).rejects.toBeDefined()
  for (const change of [
    { amountMinor: "151" },
    { amountMinor: "101" },
    { amountMinor: "0" },
    { reason: " " },
    { effectiveAt: new Date("2026-10-02") },
    { effectiveAt: new Date("invalid") },
  ])
    await expect(
      getFinanceSupplierAllocationReleaseReview(fixture(), {
        ...release,
        ...change,
      }),
    ).rejects.toBeDefined()
})

const reverseInput = {
  tenantId: "tenant",
  actorUserId: "owner",
  bookId: "book",
  paymentId: "payment",
  effectiveAt: date,
  reason: "Duplicate payment record",
}
test("purchase payment reversal reviews the whole original payment and restores only its payable", async () => {
  const review = await getFinancePurchasePaymentReversalReview(
    fixture(),
    reverseInput,
  )
  expect(review).toMatchObject({
    paymentId: "payment",
    paymentJournalId: "payment-journal",
    supplierEntryId: "payment-entry",
    reference: "ORIGINAL",
    amountMinor: "50",
    moneyAccountId: "cash",
    moneyAccountName: "Shop cash",
    paidBeforeMinor: "100",
    paidAfterMinor: "50",
    outstandingBeforeMinor: "900",
    outstandingAfterMinor: "950",
    paymentEffectiveAt: "2026-10-03T12:00:00.123Z",
    effectiveAt: date.toISOString(),
    reason: reverseInput.reason,
    moneyTransfer: "NOT_PERFORMED",
  })
  expect(review.lines).toEqual([
    {
      accountId: "payable",
      accountName: "Supplier payable",
      debitMinor: "0",
      creditMinor: "50",
    },
    {
      accountId: "cash",
      accountName: "Shop cash",
      debitMinor: "50",
      creditMinor: "0",
    },
  ])
})
test("purchase payment reversal refuses altered original sources, settled history, authority and cutoff", async () => {
  for (const options of [
    { missingPayment: true },
    { reversedPayment: true },
    { reversedPaymentJournal: true },
    { malformedPayment: true },
    { wrongPaymentActor: true },
    { wrongPaymentSupplier: true },
    { wrongPaymentAccount: true },
    { archivedPaymentAccount: true },
    { insufficientPaid: true },
    { denied: true },
    { missingBook: true },
    { closed: true },
    { missingBill: true },
    { voided: true },
    { corrected: true },
    { malformedBill: true },
    { archivedControl: true },
    { latestBill: true },
  ])
    await expect(
      getFinancePurchasePaymentReversalReview(fixture(options), reverseInput),
    ).rejects.toThrow()
  await expect(
    getFinancePurchasePaymentReversalReview(fixture(), {
      ...reverseInput,
      effectiveAt: new Date("2026-10-02"),
    }),
  ).rejects.toThrow("cannot precede")
})
