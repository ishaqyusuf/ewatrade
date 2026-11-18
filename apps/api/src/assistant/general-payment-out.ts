import {
  type GeneralReviewPresentation,
  type PaymentOut,
  belowZeroQuestion,
  belowZeroReviewLine,
  compactPaymentOut,
  generalMoney,
  generalReviewPresentationSchema,
  maskAccountNumber,
  normalizedSaleName,
  paymentOutQuestion,
  paymentOutStep,
  paymentOutType,
  paymentOutTypeLabel,
  receiptDate,
  receiptSourceLine,
  similarSaleNames,
} from "@ewatrade/assistant/general/contracts"
import {
  type FinanceExpenseInput,
  type FinanceMoneyInput,
  assertFinancePostingDate,
  getFinanceExpenseReview,
  getFinanceMoneyMovementReview,
  recordFinanceExpenseInTransaction,
  recordFinanceMoneyMovementInTransaction,
} from "@ewatrade/db/queries"
import { TRPCError } from "@trpc/server"
import { z } from "zod"
import { assertFinanceAccess } from "../trpc/finance-procedure"
import type {
  GeneralActionAdapter,
  GeneralTransactionContext,
} from "./general-actions"
import { requireGeneralScope } from "./general-context"
import {
  balanceChangeLine,
  moneyAccountBalances,
  moneyBelowZero,
} from "./general-money-balances"
import { proposalDigest } from "./proposal-security"

function refuse(message: string): never {
  throw new TRPCError({ code: "BAD_REQUEST", message })
}
const sameName = (a: string, b: string) =>
  normalizedSaleName(a) === normalizedSaleName(b)

/** The Book, its active money accounts and expense categories. */
export async function paymentOutOptions(ctx: GeneralTransactionContext) {
  assertFinanceAccess(ctx.tenantContext)
  const scope = requireGeneralScope(ctx)
  const book = await ctx.db.financeBook.findUnique({
    where: {
      tenantId_currencyCode: {
        tenantId: scope.tenantId,
        currencyCode: ctx.tenantContext.tenant.currencyCode,
      },
    },
    select: {
      id: true,
      currencyCode: true,
      startsAt: true,
      closedThrough: true,
      timezone: true,
    },
  })
  if (!book) refuse("Set up Finance first.")
  const rows = await ctx.db.financeAccount.findMany({
    where: {
      bookId: book.id,
      archivedAt: null,
      purpose: { in: ["CASH", "BANK", "CLEARING", "OPERATING_EXPENSE"] },
    },
    select: {
      id: true,
      code: true,
      name: true,
      kind: true,
      purpose: true,
      bankAccountNumber: true,
    },
    orderBy: { code: "asc" },
    take: 300,
  })
  return {
    book,
    accounts: rows.filter(
      (row) =>
        row.kind === "ASSET" &&
        ["CASH", "BANK", "CLEARING"].includes(row.purpose),
    ),
    categories: rows.filter(
      (row) => row.kind === "EXPENSE" && row.purpose === "OPERATING_EXPENSE",
    ),
  }
}
type Options = Awaited<ReturnType<typeof paymentOutOptions>>
type Account = Options["accounts"][number]

/** "Main bank ··4417" when a 10-digit number is saved. */
export function moneyAccountLabel(
  account: Pick<Account, "name" | "bankAccountNumber">,
) {
  return /^\d{10}$/.test(account.bankAccountNumber ?? "")
    ? `${account.name} ${maskAccountNumber(account.bankAccountNumber ?? "")}`
    : account.name
}

const description = (input: PaymentOut) =>
  input.summary ??
  (paymentOutType(input) === "OWNER_WITHDRAWAL"
    ? `Owner withdrawal · ${input.recipientName}`
    : `Payment to ${input.recipientName}`)

/** The canonical command each type composes: a paid expense or an owner withdrawal. */
function canonical(ctx: GeneralTransactionContext, input: PaymentOut) {
  const scope = requireGeneralScope(ctx)
  if (paymentOutStep(input) !== "review")
    refuse("Answer the payment questions first.")
  const bookId = input.bookId ?? refuse("Set up Finance first.")
  const accountId = input.fromMoneyAccountId ?? refuse("Which account?")
  const amountMinor = String(input.amountMinor)
  const at = new Date(input.effectiveAt ?? refuse("Review the date again."))
  const actor = {
    tenantId: scope.tenantId,
    actorUserId: scope.userId,
    storeId: scope.storeId,
    bookId,
  }
  if (paymentOutType(input) === "OWNER_WITHDRAWAL")
    return {
      kind: "movement" as const,
      input: {
        ...actor,
        accountId,
        kind: "OWNER_WITHDRAWAL" as const,
        amountMinor,
        description: description(input),
        effectiveAt: at,
      } satisfies Omit<FinanceMoneyInput, "clientCommandId">,
    }
  return {
    kind: "expense" as const,
    input: {
      ...actor,
      payeeName: input.recipientName ?? refuse("Who was it paid to?"),
      description: description(input),
      incurredAt: at,
      lines: [
        {
          accountId: input.expenseCategoryId ?? refuse("Which category?"),
          description: description(input),
          amountMinor,
        },
      ],
      payment: {
        funding: "BUSINESS_ACCOUNT" as const,
        accountId,
        amountMinor,
        effectiveAt: at,
      },
    } satisfies Omit<FinanceExpenseInput, "clientCommandId">,
  }
}

async function current(ctx: GeneralTransactionContext, input: PaymentOut) {
  const scope = requireGeneralScope(ctx)
  const options = await paymentOutOptions(ctx)
  if (input.bookId && input.bookId !== options.book.id)
    refuse("Use this business's Finance Book.")
  const from = options.accounts.find((a) => a.id === input.fromMoneyAccountId)
  if (input.fromMoneyAccountId && !from)
    refuse("Choose an active account from this business.")
  const category = options.categories.find(
    (a) => a.id === input.expenseCategoryId,
  )
  if (input.expenseCategoryId && !category)
    refuse("Choose an active expense category from this business.")
  // An outside recipient is never one of the business's own accounts.
  if (
    input.recipientName &&
    options.accounts.some((a) => sameName(a.name, input.recipientName ?? ""))
  )
    refuse(
      `${input.recipientName} is one of your accounts. Record it as a move between your accounts.`,
    )
  if (input.effectiveAt)
    assertFinancePostingDate({
      effectiveAt: new Date(input.effectiveAt),
      startsAt: options.book.startsAt,
      closedThrough: options.book.closedThrough,
      now: new Date(),
    })
  let review: unknown = null
  if (paymentOutStep(input) === "review") {
    const command = canonical(ctx, input)
    review =
      command.kind === "movement"
        ? await getFinanceMoneyMovementReview(ctx.db, command.input)
        : await getFinanceExpenseReview(ctx.db, command.input)
  }
  // A new negative (or another account or amount than acknowledged) needs Record anyway again.
  const belowZero =
    paymentOutStep(input) === "review" && from
      ? await moneyBelowZero(ctx, options.book.id, {
          accountId: from.id,
          amountMinor: input.amountMinor,
          belowZero: input.belowZero,
        })
      : { warning: undefined, needsAnswer: false }
  return {
    scope,
    options,
    from,
    category,
    belowZero,
    target: {
      id: options.book.id,
      revision: proposalDigest({
        book: options.book,
        from,
        category,
        review,
        needsRecordAnyway: belowZero.needsAnswer,
      }),
    },
  }
}

/** Refuses a save that newly takes the paying account below zero, with the same warning. */
function assertBelowZeroAnswered(info: Awaited<ReturnType<typeof current>>) {
  const warning = info.belowZero.warning
  if (info.belowZero.needsAnswer && warning)
    refuse(
      `${belowZeroQuestion(warning, { accountName: info.from ? moneyAccountLabel(info.from) : "This account", currencyCode: info.options.book.currencyCode }).question} Reply Record anyway or Change account.`,
    )
}

/** Full card facts for a reviewable payment out; never a sent-money claim. */
export function paymentOutReviewPresentation(
  input: PaymentOut,
  facts: {
    businessName: string
    storeName: string
    currencyCode: string
    timezone: string
    from?: Pick<Account, "name" | "purpose" | "bankAccountNumber">
    category?: { name: string }
    balance?: string
    /** "⚠️ Below zero: Main bank goes to −₦3,800.00" after Record anyway. */
    warning?: string
  },
): GeneralReviewPresentation | undefined {
  const type = paymentOutType(input)
  if (
    paymentOutStep(input) !== "review" ||
    !input.effectiveAt ||
    !facts.timezone ||
    !facts.from ||
    (type !== "OWNER_WITHDRAWAL" && !facts.category)
  )
    return undefined
  const date = receiptDate(input.receipt, input.effectiveAt, facts.timezone)
  const presentation: GeneralReviewPresentation = {
    summary: {
      party: `Payment out · ${input.recipientName}`,
      context: input.receipt?.account
        ? `${input.receipt.account} · Not one of your accounts`
        : "Not one of your accounts",
      amount: generalMoney(input.amountMinor ?? 0, facts.currencyCode),
      amountLabel: "Paid out",
    },
    facts: [
      { label: "Type", value: paymentOutTypeLabel[type] },
      { label: "From", value: moneyAccountLabel(facts.from) },
      { label: "Date", value: date.value },
      ...(facts.warning
        ? [
            {
              label: "Warning",
              value: facts.warning.replace(/^⚠️ /, "").slice(0, 160),
            },
          ]
        : []),
      { label: "Currency", value: facts.currencyCode },
      { label: "Effective at (UTC)", value: input.effectiveAt },
      { label: "Book timezone", value: facts.timezone },
    ],
    sections: [
      {
        title: "Payment details",
        rows: [
          {
            label: "Book",
            value: `${facts.businessName} · ${facts.currencyCode}`,
            detail: "Existing Book",
          },
          { label: "Store", value: facts.storeName },
          {
            label: "To",
            value: input.recipientName ?? "",
            detail: "Not one of your accounts · no account is created",
          },
          {
            label: "From",
            value: moneyAccountLabel(facts.from),
            detail: `Existing ${facts.from.purpose} account`,
          },
          ...(type === "OWNER_WITHDRAWAL"
            ? []
            : [
                {
                  label: "Category",
                  value: facts.category?.name ?? "",
                  detail:
                    type === "EXPENSE"
                      ? "Existing expense category"
                      : "Payment out · recorded as a paid expense",
                },
              ]),
          // 21p: the caption's day, with the receipt's own time under it.
          ...(date.receipt
            ? [{ label: "Date", value: date.value, detail: date.receipt }]
            : []),
          ...(input.receipt
            ? [
                {
                  label: "Source",
                  value: receiptSourceLine(input.receipt).replace(/\.$/, ""),
                  ...(input.receipt.receiptAmountMinor
                    ? {
                        detail: `The receipt shows ${generalMoney(input.receipt.receiptAmountMinor, facts.currencyCode)}`,
                      }
                    : {}),
                },
              ]
            : []),
          ...(facts.balance
            ? [
                {
                  label: facts.from.name,
                  value: facts.balance.split(": ").slice(1).join(": "),
                  detail: "Recorded balance before → after",
                },
              ]
            : []),
        ],
        note: `Summary: ${input.summary ?? "None"}`,
      },
    ],
    note: "Records money already paid. Nothing changes until you confirm. EwaTrade does not send money.",
  }
  const parsed = generalReviewPresentationSchema.safeParse(presentation)
  return parsed.success ? parsed.data : undefined
}

export const paymentOutRecord = {
  stale: "Your accounts or the posting period changed. Review again.",
  unavailable: "Check the payment details, then review again.",
  async prepare(ctx, input) {
    const options = await paymentOutOptions(ctx)
    if (input.bookId && input.bookId !== options.book.id)
      refuse("Use this business's Finance Book.")
    let draft: PaymentOut = {
      ...input,
      bookId: options.book.id,
      effectiveAt: input.effectiveAt ?? new Date().toISOString(),
    }
    const at = new Date(draft.effectiveAt ?? "")
    if (at.getTime() > Date.now())
      refuse("Payments can't be dated after today.")
    const start = options.book.startsAt
    if (at < start) {
      if (at.toISOString().slice(0, 10) === start.toISOString().slice(0, 10))
        draft.effectiveAt = start.toISOString()
      else
        refuse(
          `Bookkeeping starts on ${start.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}.`,
        )
    }
    if (
      draft.fromMoneyAccountId &&
      !options.accounts.some((a) => a.id === draft.fromMoneyAccountId)
    )
      refuse("Choose an active account from this business.")
    const exact = draft.fromMoneyAccountId
      ? options.accounts.find((a) => a.id === draft.fromMoneyAccountId)
      : draft.fromAccountName
        ? options.accounts.find((a) =>
            sameName(a.name, draft.fromAccountName ?? ""),
          )
        : undefined
    const cash =
      draft.fromAccountName &&
      normalizedSaleName(draft.fromAccountName) === "cash"
        ? options.accounts.filter((a) => a.purpose === "CASH")
        : []
    const from = exact ?? (cash.length === 1 ? cash[0] : undefined)
    if (from)
      draft = {
        ...draft,
        fromMoneyAccountId: from.id,
        fromAccountName: from.name,
      }
    // Payment out uses the configured Operating expenses fallback, as simple
    // expenses do; Expense uses the chosen existing category. Never invented.
    const type = paymentOutType(draft)
    if (type === "OWNER_WITHDRAWAL")
      draft = {
        ...draft,
        expenseCategoryId: undefined,
        categoryName: undefined,
      }
    else {
      const byId = options.categories.find(
        (a) => a.id === draft.expenseCategoryId,
      )
      const category =
        type === "PAYMENT_OUT"
          ? (options.categories.find((a) => a.code === "6000") ?? byId)
          : (byId ??
            (draft.categoryName
              ? options.categories.find((a) =>
                  sameName(a.name, draft.categoryName ?? ""),
                )
              : undefined))
      draft = category
        ? {
            ...draft,
            expenseCategoryId: category.id,
            categoryName: category.name,
          }
        : { ...draft, expenseCategoryId: undefined }
    }
    if (draft.type === "PAYMENT_OUT") draft.type = undefined
    // Warn once when the paying account's recorded balance would go below zero.
    draft.belowZero = (
      await moneyBelowZero(ctx, options.book.id, {
        accountId: draft.fromMoneyAccountId,
        amountMinor: draft.amountMinor,
        belowZero: draft.belowZero,
      })
    ).warning
    if (
      draft.summary &&
      (draft.ask === "summary" || draft.ask === "summary_text")
    )
      draft.ask = undefined
    return compactPaymentOut(draft)
  },
  async validate(ctx, input, lock) {
    if (lock && paymentOutStep(input) !== "review")
      refuse("Answer the payment questions first.")
    const info = await current(ctx, input)
    if (lock) assertBelowZeroAnswered(info)
    return info.target
  },
  async review(ctx, input) {
    const info = await current(ctx, input)
    const step = paymentOutStep(input)
    const currencyCode = info.options.book.currencyCode
    const ask = paymentOutQuestion(input, { currencyCode })
    const close = input.fromAccountName
      ? similarSaleNames(input.fromAccountName, info.options.accounts)
      : []
    const choices =
      step === "from"
        ? (close.length ? close : info.options.accounts)
            .slice(0, 8)
            .map((a) => ({
              label: moneyAccountLabel(a),
              text: `Use from account: ${a.id}`,
            }))
        : step === "category"
          ? info.options.categories.slice(0, 8).map((a) => ({
              label: a.name,
              text: `Use expense category: ${a.id}`,
            }))
          : (ask?.choices ?? [])
    const amount =
      input.amountMinor === undefined
        ? "Amount pending"
        : generalMoney(input.amountMinor, currencyCode)
    const balance =
      step === "review" && info.from && input.amountMinor !== undefined
        ? balanceChangeLine(
            moneyAccountLabel(info.from),
            (
              await moneyAccountBalances(ctx, info.options.book.id, [
                info.from.id,
              ])
            ).get(info.from.id) ?? 0n,
            -BigInt(input.amountMinor),
            currencyCode,
          )
        : undefined
    const type = paymentOutType(input)
    const date = input.effectiveAt
      ? receiptDate(
          input.receipt,
          input.effectiveAt,
          info.options.book.timezone,
        )
      : undefined
    const warning =
      step === "review" && input.belowZero?.acknowledged
        ? belowZeroReviewLine(
            input.belowZero,
            info.from ? moneyAccountLabel(info.from) : "From",
            currencyCode,
          )
        : undefined
    return {
      target: info.target,
      question: ask?.question,
      choices,
      lines: [
        `${amount} to ${input.recipientName ?? "someone outside"}${input.receipt?.account ? ` · ${input.receipt.account}` : ""} · Not one of your accounts`,
        `Type: ${paymentOutTypeLabel[type]}${type === "EXPENSE" && info.category ? ` · ${info.category.name}` : ""}`,
        `From: ${info.from ? moneyAccountLabel(info.from) : (input.fromAccountName ?? "pending")}`,
        `Date: ${date ? `${date.value}${date.receipt ? ` (${date.receipt.replace(/^Receipt says/, "receipt says")})` : ""}` : "pending"}`,
        ...(input.summary ? [`Summary: ${input.summary}`] : []),
        ...(balance ? [balance] : []),
        ...(warning ? [warning] : []),
        // 21o–21s: where the facts came from.
        ...(input.receipt?.receiptAmountMinor
          ? [
              `The receipt shows ${generalMoney(input.receipt.receiptAmountMinor, currencyCode)}.`,
            ]
          : []),
        ...(input.receipt ? [receiptSourceLine(input.receipt)] : []),
      ],
      presentation: paymentOutReviewPresentation(input, {
        businessName: ctx.tenantContext.tenant.name,
        storeName: ctx.tenantContext.activeStore?.name ?? "",
        currencyCode,
        timezone: info.options.book.timezone,
        from: info.from,
        category: info.category,
        balance,
        warning,
      }),
    }
  },
  async execute(ctx, input, key) {
    const info = await current(ctx, input)
    assertBelowZeroAnswered(info)
    const from = info.from ?? refuse("Choose the account it left.")
    const command = canonical(ctx, input)
    if (command.kind === "movement")
      z.object({ entryId: z.string().min(1) }).parse(
        await recordFinanceMoneyMovementInTransaction(ctx.db, {
          ...command.input,
          clientCommandId: key,
        }),
      )
    else
      z.object({ id: z.string().min(1) }).parse(
        await recordFinanceExpenseInTransaction(ctx.db, {
          ...command.input,
          clientCommandId: key,
        }),
      )
    const currencyCode = info.options.book.currencyCode
    const after = (
      await moneyAccountBalances(ctx, info.options.book.id, [from.id])
    ).get(from.id)
    const type = paymentOutType(input)
    return {
      kind: "finance_money_account" as const,
      recordId: from.id,
      bookId: info.options.book.id,
      title: `${paymentOutTypeLabel[type]} recorded`,
      detail: [
        `${generalMoney(input.amountMinor ?? 0, currencyCode)} to ${input.recipientName}${input.summary ? ` · ${input.summary}` : ""}.`,
        after === undefined
          ? ""
          : `${moneyAccountLabel(from)}: ${generalMoney(after, currencyCode)}.`,
      ]
        .filter(Boolean)
        .join(" "),
    }
  },
} satisfies GeneralActionAdapter<PaymentOut>
