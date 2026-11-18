import {
  type GeneralMoneyAccountActivity,
  MONEY_ACCOUNT_ACTIVITY_ROWS,
  generalMoneyAccountActivityAnswer,
  generalMoneyAccountActivitySchema,
  moneyAccountNotFoundAnswer,
  normalizedSaleName,
  similarSaleNames,
} from "@ewatrade/assistant/general/contracts"
import { createGeneralDomainCaller } from "./general-callers"
import type { GeneralContext } from "./general-context"
import { requireGeneralScope } from "./general-context"
import { moneyBookTimezone } from "./general-money-balances"
import { moneyAccountLabel } from "./general-payment-out"

/** Plain kinds for an entry's source; anything else shows its description. */
const sourceKinds: Record<string, string> = {
  TRANSFER: "Transfer",
  BILL_PAYMENT: "Payment out",
  OWNER_BILL_PAYMENT: "Payment out",
  OPENING_BALANCE: "Opening balance",
  OWNER_CONTRIBUTION: "Owner funds",
  OWNER_WITHDRAWAL: "Owner withdrawal",
  CUSTOMER_RECEIPT: "Payment received",
  COMMERCIAL_PAYMENT: "Payment received",
  COMMERCIAL_ORDER_COLLECTION: "Payment received",
  MONEY_REVERSAL: "Undo",
  CASH_COUNT_ADJUSTMENT: "Cash count",
}
/** Generic descriptions that add nothing under a counterparty. */
const plainDescriptions =
  /^(?:money moved|opening balance|payment to .+|owner withdrawal · .+)$/i

/**
 * The latest recorded transactions on one money account, by its name, from
 * the canonical account activity read (Workshop 21m / MA13). The account
 * balance, list and access checks are the Finance reads'; this only picks the
 * window that holds the newest rows and names who each one was with.
 */
export async function readMoneyAccountTransactions(
  fresh: GeneralContext,
  input: { accountName: string; bookId?: string },
) {
  const scope = requireGeneralScope(fresh)
  const caller = createGeneralDomainCaller(fresh).finance
  const bookId = input.bookId ?? (await caller.book())?.id
  if (!bookId) throw Error("Set up Finance first.")
  const balances = await caller.balances({ bookId })
  const accounts = balances.accounts.filter(
    (a) =>
      !a.archivedAt &&
      a.kind === "ASSET" &&
      ["CASH", "BANK", "CLEARING"].includes(a.purpose),
  )
  const wanted = input.accountName.replace(/\s+account$/i, "").trim()
  const cash =
    normalizedSaleName(wanted) === "cash"
      ? accounts.filter((a) => a.purpose === "CASH")
      : []
  const close = similarSaleNames(wanted, accounts)
  const account =
    accounts.find(
      (a) => normalizedSaleName(a.name) === normalizedSaleName(wanted),
    ) ??
    (cash.length === 1 ? cash[0] : undefined) ??
    (close.length === 1 ? close[0] : undefined)
  if (!account)
    return {
      found: false as const,
      answer: moneyAccountNotFoundAnswer(
        wanted,
        accounts.map((a) => a.name),
        balances.currencyCode,
      ),
      accounts: accounts.map((a) => a.name),
    }
  // The newest entries decide where the statement window starts.
  const newest = await fresh.db.financeJournalEntry.findMany({
    where: { bookId, lines: { some: { accountId: account.id } } },
    orderBy: [{ effectiveAt: "desc" }, { sequence: "desc" }],
    take: MONEY_ACCOUNT_ACTIVITY_ROWS + 1,
    select: { effectiveAt: true },
  })
  const startsAt = new Date(balances.startsAt)
  const oldestShown =
    newest[Math.min(newest.length, MONEY_ACCOUNT_ACTIVITY_ROWS) - 1]
  const from =
    newest.length > MONEY_ACCOUNT_ACTIVITY_ROWS && oldestShown
      ? new Date(
          Math.max(oldestShown.effectiveAt.getTime(), startsAt.getTime()),
        )
      : startsAt
  const now = new Date()
  const through = new Date(
    Math.max(now.getTime(), newest[0]?.effectiveAt.getTime() ?? 0),
  )
  let items: Awaited<ReturnType<typeof caller.accountActivity>>["items"] = []
  let cursor: string | undefined
  let snapshotSequence: string | undefined
  // Entries sharing the window's first instant can spill over one page.
  for (let page = 0; page < 4; page++) {
    const statement = await caller.accountActivity({
      bookId,
      accountId: account.id,
      from,
      through,
      limit: 50,
      ...(snapshotSequence ? { snapshotSequence } : {}),
      ...(cursor ? { cursor } : {}),
    })
    snapshotSequence = statement.snapshotSequence
    items = [...items, ...statement.items].slice(-MONEY_ACCOUNT_ACTIVITY_ROWS)
    if (!statement.nextCursor) break
    cursor = statement.nextCursor
  }
  const latest = [...items].reverse()
  const [details, others, payments] = await Promise.all([
    fresh.db.financeAccount.findFirst({
      where: { bookId, id: account.id },
      select: { name: true, bankAccountNumber: true },
    }),
    // The other side of a transfer: "From Cash till Yaba".
    fresh.db.financeJournalLine.findMany({
      where: {
        bookId,
        entryId: { in: latest.map((row) => row.id) },
        accountId: { not: account.id },
        account: {
          kind: "ASSET",
          purpose: { in: ["CASH", "BANK", "CLEARING"] },
        },
      },
      select: { entryId: true, account: { select: { name: true } } },
    }),
    // Who a payment out went to.
    fresh.db.financeBillPayment.findMany({
      where: {
        bookId,
        id: {
          in: latest.flatMap((row) =>
            /BILL_PAYMENT$/.test(row.sourceKind) && row.sourceId
              ? [row.sourceId]
              : [],
          ),
        },
      },
      select: { id: true, bill: { select: { payeeName: true } } },
    }),
  ])
  const otherAccount = new Map(
    others.map((line) => [line.entryId, line.account.name]),
  )
  const payee = new Map(
    payments.map((payment) => [payment.id, payment.bill.payeeName]),
  )
  const rows = latest.map((item) => {
    const amount = BigInt(item.debitMinor) - BigInt(item.creditMinor)
    const kind = sourceKinds[item.sourceKind]
    const other =
      item.sourceKind === "TRANSFER" ? otherAccount.get(item.id) : undefined
    const party =
      (item.sourceId ? payee.get(item.sourceId) : undefined) ??
      (other ? `${amount > 0n ? "From" : "To"} ${other}` : undefined)
    const description = item.description
      .replace(/^(?:Owner-funded payment|Payment): /, "")
      .trim()
    const note =
      party && description && !plainDescriptions.test(description)
        ? description
        : undefined
    return {
      title: (party ?? (description || kind || "Entry")).slice(0, 160),
      ...(kind ? { kind } : {}),
      ...(note ? { note: note.slice(0, 240) } : {}),
      effectiveAt: new Date(item.effectiveAt).toISOString(),
      amountMinor: amount.toString(),
      balanceAfterMinor: item.balanceMinor,
    }
  })
  const activity: GeneralMoneyAccountActivity =
    generalMoneyAccountActivitySchema.parse({
      accountId: account.id,
      bookId,
      account: moneyAccountLabel({
        name: details?.name ?? account.name,
        bankAccountNumber: details?.bankAccountNumber ?? null,
      }).slice(0, 240),
      currencyCode: balances.currencyCode,
      timeZone: await moneyBookTimezone(fresh),
      balanceMinor: account.balanceMinor,
      rows,
      more: newest.length > MONEY_ACCOUNT_ACTIVITY_ROWS,
      origin: { tenantId: scope.tenantId, storeId: scope.storeId },
    })
  return {
    found: true as const,
    answer: generalMoneyAccountActivityAnswer(activity),
    activity,
  }
}
