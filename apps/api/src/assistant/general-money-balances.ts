import { generalMoney } from "@ewatrade/assistant/general/contracts"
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
