import { z } from "zod"
import type { Prisma } from "../../../generated/prisma/client"
import type { FinanceActor } from "../finance/access"
import { reviewFinanceBillPaymentSource } from "../finance/bill-payment-source"
import {
  type FinanceExpenseInput,
  payFinanceBillInTransaction,
  recordFinanceExpenseInTransaction,
} from "../finance/bills"
import { financePostingCommandId } from "../finance/commands"
import { normalizeFinanceExpense } from "../finance/expense-input"
import {
  FinanceError,
  assertFinancePostingDate,
  financeAmount,
} from "../finance/rules"

const identifier = z.string().min(1).max(128)
const reference = z.string().trim().max(160).optional()
const base = {
  bookId: identifier,
  accountId: identifier,
  description: z.string().trim().min(1).max(500),
}

export const billPaymentRequestSchema = z
  .object({
    ...base,
    kind: z.literal("BILL_PAYMENT"),
    billId: identifier,
    reference,
  })
  .strict()

export const expensePaymentRequestSchema = z
  .object({
    ...base,
    description: base.description.max(200),
    kind: z.literal("EXPENSE_PAYMENT"),
    expense: z
      .object({
        payeeName: z.string().trim().min(1).max(160),
        categoryAccountId: identifier,
        incurredAt: z.iso.datetime(),
        dueAt: z.iso.datetime().optional(),
        totalMinor: z.string().regex(/^[1-9][0-9]{0,18}$/),
        reference,
        storeId: identifier.optional(),
      })
      .strict(),
  })
  .strict()

type ExpensePayoutInstruction = z.infer<typeof expensePaymentRequestSchema>
type BillPayoutInstruction =
  | z.infer<typeof billPaymentRequestSchema>
  | ExpensePayoutInstruction

type Payment = FinanceActor & { amountMinor: string; effectiveAt: Date }

function expenseInput(
  instruction: ExpensePayoutInstruction,
  actor: FinanceActor,
): Omit<FinanceExpenseInput, "clientCommandId"> {
  const { expense } = instruction
  return {
    tenantId: actor.tenantId,
    actorUserId: actor.actorUserId,
    bookId: instruction.bookId,
    payeeName: expense.payeeName,
    description: instruction.description,
    reference: expense.reference,
    incurredAt: new Date(expense.incurredAt),
    dueAt: expense.dueAt ? new Date(expense.dueAt) : undefined,
    storeId: expense.storeId,
    lines: [
      {
        accountId: expense.categoryAccountId,
        description: instruction.description,
        amountMinor: expense.totalMinor,
      },
    ],
  }
}

export async function reviewBillPayout(
  tx: Prisma.TransactionClient,
  book: { id: string; startsAt: Date; closedThrough: Date | null },
  instruction: BillPayoutInstruction,
  input: Payment,
) {
  assertFinancePostingDate({
    effectiveAt: input.effectiveAt,
    startsAt: book.startsAt,
    closedThrough: book.closedThrough,
    now: new Date(),
  })
  if (instruction.kind === "BILL_PAYMENT") {
    const { payable } = await reviewFinanceBillPaymentSource(
      tx,
      {
        ...input,
        billId: instruction.billId,
        bookId: book.id,
        accountId: instruction.accountId,
        reference: instruction.reference,
      },
      book,
    )
    if (payable.archivedAt)
      throw new FinanceError("NOT_FOUND", "The payable account is unavailable.")
    return
  }

  const expense = expenseInput(instruction, input)
  const { totalMinor } = normalizeFinanceExpense(expense)
  if (financeAmount(input.amountMinor) > totalMinor)
    throw new FinanceError(
      "INVALID_AMOUNT",
      "Payment exceeds the expense total.",
    )
  if (expense.incurredAt > input.effectiveAt)
    throw new FinanceError(
      "INVALID_JOURNAL",
      "A payment cannot precede the expense.",
    )
  assertFinancePostingDate({
    effectiveAt: expense.incurredAt,
    startsAt: book.startsAt,
    closedThrough: book.closedThrough,
    now: new Date(),
  })
  const [category, payable, store] = await Promise.all([
    tx.financeAccount.findFirst({
      where: {
        id: instruction.expense.categoryAccountId,
        bookId: book.id,
        kind: "EXPENSE",
        purpose: "OPERATING_EXPENSE",
        archivedAt: null,
      },
      select: { id: true },
    }),
    tx.financeAccount.findFirst({
      where: { bookId: book.id, code: "2000", archivedAt: null },
      select: { id: true },
    }),
    expense.storeId
      ? tx.store.findFirst({
          where: { id: expense.storeId, tenantId: input.tenantId },
          select: { id: true },
        })
      : null,
  ])
  if (!category || !payable || (expense.storeId && !store))
    throw new FinanceError(
      "NOT_FOUND",
      "The expense category, payable account or store is unavailable.",
    )
}

export async function postBillPayout(
  tx: Prisma.TransactionClient,
  instruction: BillPayoutInstruction,
  input: Payment & { payoutId: string },
): Promise<string> {
  const clientCommandId = `connected-payout:${input.payoutId}`
  const billId =
    instruction.kind === "BILL_PAYMENT"
      ? instruction.billId
      : (
          await recordFinanceExpenseInTransaction(tx, {
            ...expenseInput(instruction, input),
            clientCommandId: financePostingCommandId(
              clientCommandId,
              "expense",
            ),
          })
        ).id
  const payment = await payFinanceBillInTransaction(
    tx,
    {
      tenantId: input.tenantId,
      actorUserId: input.actorUserId,
      bookId: instruction.bookId,
      billId,
      clientCommandId,
      accountId: instruction.accountId,
      amountMinor: input.amountMinor,
      effectiveAt: input.effectiveAt,
      reference:
        instruction.kind === "BILL_PAYMENT"
          ? instruction.reference
          : instruction.expense.reference,
    },
    { connectedPayoutId: input.payoutId, kind: instruction.kind },
  )
  const journal = await tx.financeJournalEntry.findUniqueOrThrow({
    where: {
      bookId_sourceKind_sourceId: {
        bookId: instruction.bookId,
        sourceKind: "BILL_PAYMENT",
        sourceId: payment.id,
      },
    },
    select: { id: true },
  })
  return journal.id
}
