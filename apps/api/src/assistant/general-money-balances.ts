import {
  type BelowZeroWarning,
  belowZeroNeedsAnswer,
  generalMoney,
  nextBelowZeroWarning,
} from "@ewatrade/assistant/general/contracts"
import type { GeneralTransactionContext } from "./general-actions"
import { requireGeneralScope } from "./general-context"

/**
 * Recorded journal balances (debit − credit) of a few cash/bank accounts in
 * one grouped read. Display only: reviews show `before → after`, receipts the
 * new balance. Never used for a posting decision.
 */
export async function moneyAccountBalances(
  ctx: GeneralTransactionContext,
  bookId: string | undefined,
  accountIds: Array<string | undefined>,
) {
  const ids = [...new Set(accountIds.filter((id): id is string => !!id))]
  const balances = new Map<string, bigint>()
  if (!bookId || !ids.length) return balances
  const rows = await ctx.db.financeJournalLine.groupBy({
    by: ["accountId"],
    where: { bookId, accountId: { in: ids } },
    _sum: { debitMinor: true, creditMinor: true },
  })
  for (const id of ids) balances.set(id, 0n)
  for (const row of rows)
    balances.set(
      row.accountId,
      BigInt(row._sum.debitMinor ?? 0n) - BigInt(row._sum.creditMinor ?? 0n),
    )
  return balances
}

/** "Main bank: ₦1,240,000.00 → ₦1,220,000.00". */
export function balanceChangeLine(
  name: string,
  before: bigint,
  change: bigint,
  currencyCode: string,
) {
  return `${name}: ${generalMoney(before, currencyCode)} → ${generalMoney(before + change, currencyCode)}`
}

/** The Book's time zone for resolving "yesterday"; the business's before a Book exists. */
export async function moneyBookTimezone(ctx: GeneralTransactionContext) {
  const scope = requireGeneralScope(ctx)
  const book = await ctx.db.financeBook.findUnique({
    where: {
      tenantId_currencyCode: {
        tenantId: scope.tenantId,
        currencyCode: ctx.tenantContext.tenant.currencyCode,
      },
    },
    select: { timezone: true },
  })
  return book?.timezone || ctx.tenantContext.tenant.timezone || "Africa/Lagos"
}

/**
 * The paying account's recorded balance against a draft's amount: the
 * below-zero warning to keep on the draft, and whether a fresh Record anyway
 * is needed (a new negative, or another account or amount than acknowledged).
 */
export async function moneyBelowZero(
  ctx: GeneralTransactionContext,
  bookId: string | undefined,
  draft: {
    accountId?: string
    amountMinor?: number
    belowZero?: BelowZeroWarning
  },
) {
  const { accountId, amountMinor } = draft
  if (!bookId || !accountId || amountMinor === undefined)
    return { warning: undefined, needsAnswer: false }
  const fresh = {
    accountId,
    amountMinor,
    balanceMinor:
      (await moneyAccountBalances(ctx, bookId, [accountId])).get(accountId) ??
      0n,
  }
  return {
    warning: nextBelowZeroWarning(draft.belowZero, fresh),
    needsAnswer: belowZeroNeedsAnswer(draft.belowZero, fresh),
  }
}
