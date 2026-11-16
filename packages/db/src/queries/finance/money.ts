import { reviewFinanceMoneySources } from "./money-source-review"
import { runInOwnTransaction } from "../own-transaction"
import type { Prisma, PrismaClient } from "../../../generated/prisma/client"
import { type FinanceActor, lockFinanceBook } from "./access"
import { postFinanceJournalInTransaction } from "./posting"
import { FinanceError, financeAmount } from "./rules"

export type FinanceMoneyInput = FinanceActor & {
  bookId: string
  clientCommandId: string
  accountId: string
  amountMinor: string
  description: string
  effectiveAt: Date
  storeId?: string
} & (
    | { kind: "TRANSFER"; destinationAccountId: string }
    | {
        kind: "OWNER_CONTRIBUTION" | "OWNER_WITHDRAWAL" | "OPENING_BALANCE"
        destinationAccountId?: never
      }
  )

export function recordFinanceMoneyMovement(
  db: PrismaClient,
  input: FinanceMoneyInput,
) {
  return runInOwnTransaction(db, (tx) =>
    recordFinanceMoneyMovementInTransaction(tx, input),
  )
}

/** Caller owns commit/rollback; all Book, account and posting checks remain canonical. */
export async function recordFinanceMoneyMovementInTransaction(
  tx: Prisma.TransactionClient,
  input: FinanceMoneyInput,
  provider?: { connectedPayoutId: string },
) {
  financeAmount(input.amountMinor)
  if (
    ![
      "TRANSFER",
      "OWNER_CONTRIBUTION",
      "OWNER_WITHDRAWAL",
      "OPENING_BALANCE",
    ].includes(input.kind)
  ) {
    throw new FinanceError(
      "INVALID_JOURNAL",
      "Choose a supported money movement.",
    )
  }
  const book = await lockFinanceBook(tx, input)
  const outgoing =
    input.kind === "TRANSFER" || input.kind === "OWNER_WITHDRAWAL"
  if (outgoing) {
    const link = await tx.connectedBankFinanceLink.findUnique({
      where: { activeAccountKey: `${book.id}:${input.accountId}` },
      select: { provider: true, environment: true, sourceFingerprint: true },
    })
    if (link || provider) {
      // The canonical journal writer still checks the exact payload on replay.
      const existingManualCommand =
        !provider && !input.clientCommandId.startsWith("connected-payout:")
          ? await tx.financeCommand.findUnique({
              where: {
                bookId_clientCommandId: {
                  bookId: book.id,
                  clientCommandId: input.clientCommandId,
                },
              },
              select: { kind: true },
            })
          : null
      const payout =
        provider &&
        link &&
        input.clientCommandId ===
          `connected-payout:${provider.connectedPayoutId}`
          ? await tx.connectedBankPayout.findFirst({
              where: {
                id: provider.connectedPayoutId,
                tenantId: input.tenantId,
                provider: link.provider,
                environment: link.environment,
                sourceFingerprint: link.sourceFingerprint,
                amountMinor: BigInt(input.amountMinor),
                status: { in: ["SUCCEEDED_UNPOSTED", "REVERSED_UNPOSTED"] },
                AND: [
                  {
                    financeInstruction: {
                      path: ["accountId"],
                      equals: input.accountId,
                    },
                  },
                  {
                    financeInstruction: {
                      path: ["bookId"],
                      equals: input.bookId,
                    },
                  },
                  {
                    financeInstruction: { path: ["kind"], equals: input.kind },
                  },
                ],
              },
              select: { id: true },
            })
          : null
      if (!payout && existingManualCommand?.kind !== "POST_JOURNAL")
        throw new FinanceError(
          "INVALID_JOURNAL",
          "Send this payout from the connected bank account.",
        )
    }
  }
  const { account, opposite } = await reviewFinanceMoneySources(tx, input, book)
  return postFinanceJournalInTransaction(tx, {
    ...input,
    sourceKind: input.kind,
    // One original opening balance per account; correction needs reversal.
    sourceId:
      input.kind === "OPENING_BALANCE" ? account.id : input.clientCommandId,
    lines: [
      {
        accountId: account.id,
        side: outgoing ? "CREDIT" : "DEBIT",
        amountMinor: input.amountMinor,
      },
      {
        accountId: opposite.id,
        side: outgoing ? "DEBIT" : "CREDIT",
        amountMinor: input.amountMinor,
      },
    ],
  })
}
