import { z } from "zod"
import type { FinanceBook, Prisma } from "../../../generated/prisma/client"
import {
  getFinancePurchasePaymentReview,
  payFinancePurchaseBillInTransaction,
  reverseFinancePurchasePaymentInTransaction,
} from "../finance/purchase-settlements"
import { FinanceError, assertFinancePostingDate } from "../finance/rules"
import { getFinanceSupplierAdvanceReview } from "../finance/supplier-advance-review"
import {
  payFinanceSupplierOpeningInTransaction,
  reviewSupplierOpeningPaymentSource,
} from "../finance/supplier-opening-payment"
import {
  recordFinanceSupplierAdvanceInTransaction,
  reverseFinanceSupplierEntryInTransaction,
} from "../finance/supplier-writes"

const identifier = z.string().min(1).max(128)
const base = {
  bookId: identifier,
  accountId: identifier,
  description: z.string().trim().min(1).max(400),
}

export const purchasePaymentRequestSchema = z
  .object({
    ...base,
    kind: z.literal("PURCHASE_PAYMENT"),
    billId: identifier,
    reference: z.string().trim().min(1).max(160).optional(),
  })
  .strict()

export const supplierAdvanceRequestSchema = z
  .object({
    ...base,
    kind: z.literal("SUPPLIER_ADVANCE"),
    supplierId: identifier,
  })
  .strict()

export const supplierOpeningPaymentRequestSchema = z
  .object({
    ...base,
    kind: z.literal("SUPPLIER_OPENING_PAYMENT"),
    supplierId: identifier,
  })
  .strict()

type SupplierPayoutInstruction =
  | z.infer<typeof purchasePaymentRequestSchema>
  | z.infer<typeof supplierAdvanceRequestSchema>
  | z.infer<typeof supplierOpeningPaymentRequestSchema>

type PayoutEffect = {
  tenantId: string
  actorUserId: string
  amountMinor: string
  effectiveAt: Date
}

export async function reviewSupplierPayout(
  tx: Prisma.TransactionClient,
  book: FinanceBook,
  instruction: SupplierPayoutInstruction,
  { amountMinor, ...effect }: PayoutEffect & { excludingPayoutId?: string },
) {
  if (instruction.bookId !== book.id)
    throw new FinanceError("NOT_FOUND", "The supplier Finance Book changed.")
  const input = {
    ...effect,
    bookId: book.id,
    moneyAccountId: instruction.accountId,
    description: instruction.description,
    amountMinor,
  }
  if (instruction.kind === "PURCHASE_PAYMENT") {
    await getFinancePurchasePaymentReview(tx, {
      ...input,
      billId: instruction.billId,
      reference: instruction.reference,
    })
    return
  }
  if (instruction.kind === "SUPPLIER_ADVANCE") {
    await getFinanceSupplierAdvanceReview(tx, {
      ...input,
      supplierId: instruction.supplierId,
    })
    return
  }
  assertFinancePostingDate({
    effectiveAt: input.effectiveAt,
    startsAt: book.startsAt,
    closedThrough: book.closedThrough,
    now: new Date(),
  })
  await reviewSupplierOpeningPaymentSource(tx, {
    ...input,
    supplierId: instruction.supplierId,
  })
}

export async function postSupplierPayout(
  tx: Prisma.TransactionClient,
  instruction: SupplierPayoutInstruction,
  { payoutId, amountMinor, ...effect }: PayoutEffect & { payoutId: string },
) {
  const input = {
    ...effect,
    bookId: instruction.bookId,
    moneyAccountId: instruction.accountId,
    description: instruction.description,
    amountMinor,
    clientCommandId: `connected-payout:${payoutId}`,
  }
  const scope = { connectedPayoutId: payoutId }
  const result =
    instruction.kind === "PURCHASE_PAYMENT"
      ? await payFinancePurchaseBillInTransaction(
          tx,
          {
            ...input,
            billId: instruction.billId,
            reference: instruction.reference,
          },
          scope,
        )
      : instruction.kind === "SUPPLIER_ADVANCE"
        ? await recordFinanceSupplierAdvanceInTransaction(
            tx,
            { ...input, supplierId: instruction.supplierId },
            scope,
          )
        : await payFinanceSupplierOpeningInTransaction(
            tx,
            { ...input, supplierId: instruction.supplierId },
            scope,
          )
  const journal = await tx.financeJournalEntry.findUnique({
    where: {
      bookId_sourceKind_sourceId: {
        bookId: input.bookId,
        sourceKind: instruction.kind,
        sourceId: result.id,
      },
    },
    select: { id: true },
  })
  if (!journal)
    throw new FinanceError(
      "CONFLICT",
      "The supplier payout posting could not be recovered.",
    )
  return journal.id
}

export async function reverseSupplierPayout(
  tx: Prisma.TransactionClient,
  {
    originalSourceId,
    sourceKind,
    postingId,
    tenantId,
    actorUserId,
    bookId,
    clientCommandId,
    effectiveAt,
    reason,
  }: {
    tenantId: string
    actorUserId: string
    bookId: string
    clientCommandId: string
    originalJournalId: string
    originalSourceId: string
    sourceKind: SupplierPayoutInstruction["kind"]
    postingId: string
    effectiveAt: Date
    reason: string
  },
) {
  const input = {
    tenantId,
    actorUserId,
    bookId,
    clientCommandId,
    effectiveAt,
    reason,
  }
  const evidence = { connectedPayoutPostingId: postingId }
  if (sourceKind === "PURCHASE_PAYMENT") {
    await reverseFinancePurchasePaymentInTransaction(
      tx,
      { ...input, paymentId: originalSourceId },
      evidence,
    )
    return
  }
  await reverseFinanceSupplierEntryInTransaction(
    tx,
    { ...input, entryId: originalSourceId },
    evidence,
  )
}
