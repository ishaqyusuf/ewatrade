import { createHash } from "node:crypto"
import {
  type GeneralReviewPresentation,
  type MoneyAccountCreate,
  generalMoney,
  generalReviewPresentationSchema,
  maskAccountNumber,
  moneyAccountCreateLabel,
  moneyAccountCreateQuestion,
  moneyAccountCreateStep,
  moneyAccountKindLabel,
  moneyAccountMoveOffer,
  normalizedSaleName,
  receiptSourceLine,
} from "@ewatrade/assistant/general/contracts"
import {
  createFinanceMoneyAccountInTransaction,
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
  createReviewedNewBook,
  isReviewedNewBookDefault,
} from "./general-reviewed-new-book"
import { proposalDigest } from "./proposal-security"

const refuse = (message: string): never => {
  throw new TRPCError({ code: "BAD_REQUEST", message })
}
const sameName = (a: string, b: string) =>
  normalizedSaleName(a) === normalizedSaleName(b)

/** The Book (if any) and every active money account name in it. */
export async function moneyAccountCreateOptions(
  ctx: GeneralTransactionContext,
) {
  assertFinanceAccess(ctx.tenantContext)
  const scope = requireGeneralScope(ctx)
  const currencyCode = ctx.tenantContext.tenant.currencyCode
  const book = await ctx.db.financeBook.findUnique({
    where: {
      tenantId_currencyCode: { tenantId: scope.tenantId, currencyCode },
    },
    select: {
      id: true,
      startsAt: true,
      closedThrough: true,
      timezone: true,
    },
  })
  const accounts = book
    ? await ctx.db.financeAccount.findMany({
        where: {
          bookId: book.id,
          kind: "ASSET",
          purpose: { in: ["CASH", "BANK", "CLEARING"] },
          archivedAt: null,
        },
        select: {
          id: true,
          name: true,
          purpose: true,
          bankAccountNumber: true,
        },
        orderBy: { code: "asc" },
        take: 500,
      })
    : []
  return { book, accounts, currencyCode }
}
type Options = Awaited<ReturnType<typeof moneyAccountCreateOptions>>

/** Opening balances are dated the day bookkeeping started; a closed first period can't take one. */
function assertOpeningAllowed(options: Options, input: MoneyAccountCreate) {
  const book = options.book
  if (!book || !input.openingBalanceMinor) return
  if (book.closedThrough && book.startsAt <= book.closedThrough)
    refuse(
      "Your first bookkeeping period is closed, so an opening balance can't be added. Send 0 to add the account empty.",
    )
}

async function current(
  ctx: GeneralTransactionContext,
  input: MoneyAccountCreate,
) {
  const scope = requireGeneralScope(ctx)
  const options = await moneyAccountCreateOptions(ctx)
  const taken = input.name
    ? options.accounts.find((row) => sameName(row.name, input.name ?? ""))
    : undefined
  if (taken)
    refuse(
      `You already have ${taken.name}. Choose a new name and review again.`,
    )
  assertOpeningAllowed(options, input)
  return {
    scope,
    options,
    target: {
      id: options.book?.id ?? scope.tenantId,
      revision: proposalDigest({
        book: options.book
          ? {
              id: options.book.id,
              startsAt: options.book.startsAt.toISOString(),
              closedThrough: options.book.closedThrough?.toISOString() ?? null,
            }
          : null,
      }),
    },
  }
}

function bookStartDay(startsAt: Date, timezone: string) {
  return startsAt.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: timezone,
  })
}

/** Full, masked card facts; never the whole account number. */
export function moneyAccountCreateReviewPresentation(
  input: MoneyAccountCreate,
  facts: {
    businessName: string
    currencyCode: string
    timezone: string
    book: { startsAt: Date } | null
  },
): GeneralReviewPresentation | undefined {
  if (moneyAccountCreateStep(input) !== "review" || !input.name || !input.kind)
    return undefined
  const opening = input.openingBalanceMinor ?? 0
  const kind = moneyAccountKindLabel[input.kind]
  const presentation: GeneralReviewPresentation = {
    summary: {
      party: "New account",
      context: `${input.name} · ${kind}`,
      amount: generalMoney(opening, facts.currencyCode),
      amountLabel: "Opening balance",
    },
    facts: [
      ...(input.kind === "CASH"
        ? []
        : [
            {
              label: input.kind === "MOBILE_MONEY" ? "Provider" : "Bank",
              value: input.bankName ?? "",
            },
            {
              label: "Account number",
              value: input.accountNumber
                ? maskAccountNumber(input.accountNumber)
                : "Not added",
            },
          ]),
      { label: "As of", value: "Today" },
    ],
    sections: [
      {
        title: "Account details",
        rows: [
          {
            label: "Book",
            value: `${facts.businessName} · ${facts.currencyCode}`,
            detail: facts.book
              ? `Existing Book · opening balances are dated ${bookStartDay(facts.book.startsAt, facts.timezone)}, when bookkeeping started`
              : "Create Book when added · bookkeeping starts today",
          },
          {
            label: "Type",
            value: kind,
            detail:
              input.kind === "MOBILE_MONEY"
                ? "Tracked like a bank account"
                : input.kind === "CASH"
                  ? "No bank or account number"
                  : input.accountNumber
                    ? undefined
                    : "Add the number later on the account page",
          },
        ],
      },
    ],
    note:
      opening > 0
        ? "Counts as an opening balance, not income or owner funds. Nothing changes until you confirm."
        : "No opening balance is recorded for an empty account. Nothing changes until you confirm.",
  }
  const parsed = generalReviewPresentationSchema.safeParse(presentation)
  return parsed.success ? parsed.data : undefined
}

/** "Zenith Main added with ₦450,000.00." */
export function moneyAccountCreatedText(
  input: MoneyAccountCreate,
  currencyCode: string,
) {
  const opening = input.openingBalanceMinor ?? 0
  return opening > 0
    ? `${input.name} added with ${generalMoney(opening, currencyCode)}.`
    : `${input.name} added. No opening balance.`
}

const without = <T extends object>(value: T) =>
  Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as T

export const moneyAccountCreateRecord = {
  stale: "Your accounts changed. Review the new account again.",
  unavailable: "Check the account details, then review again.",
  async prepare(ctx, input) {
    let draft = { ...input }
    if (draft.kind === "CASH")
      draft = {
        ...draft,
        bankName: undefined,
        accountNumber: undefined,
        skipNumber: undefined,
        badNumberDigits: undefined,
      }
    const options = await moneyAccountCreateOptions(ctx)
    const taken = draft.name
      ? options.accounts.find((row) => sameName(row.name, draft.name ?? ""))
      : undefined
    // Names are unique in the Book: never a second Main bank.
    if (taken)
      draft = {
        ...draft,
        name: undefined,
        takenName: taken.name,
        takenNumberEnding: /^\d{10}$/.test(taken.bankAccountNumber ?? "")
          ? taken.bankAccountNumber?.slice(-4)
          : undefined,
      }
    return without(draft)
  },
  async validate(ctx, input, lock) {
    if (lock && moneyAccountCreateStep(input) !== "review")
      refuse("Answer the account questions first.")
    return (await current(ctx, input)).target
  },
  async review(ctx, input) {
    const info = await current(ctx, input)
    const ask = moneyAccountCreateQuestion(input, info.options.currencyCode)
    const opening = input.openingBalanceMinor
    return {
      target: info.target,
      question: ask?.question,
      choices: ask?.choices ?? [],
      lines: [
        moneyAccountCreateLabel(input),
        opening === undefined
          ? "Opening balance pending"
          : `Opening balance: ${generalMoney(opening, info.options.currencyCode)} · as of today`,
        ...(input.thenMove
          ? [
              `Then: move ${generalMoney(input.thenMove.amountMinor, info.options.currencyCode)}${input.thenMove.fromAccountName ? ` from ${input.thenMove.fromAccountName}` : ""} into it (asked after you confirm)`,
            ]
          : []),
        // 21r: added from a receipt; its money is the move asked next.
        ...(input.thenMove?.receipt
          ? [receiptSourceLine(input.thenMove.receipt)]
          : []),
      ],
      presentation: moneyAccountCreateReviewPresentation(input, {
        businessName: ctx.tenantContext.tenant.name,
        currencyCode: info.options.currencyCode,
        timezone:
          info.options.book?.timezone ?? ctx.tenantContext.tenant.timezone,
        book: info.options.book,
      }),
    }
  },
  async execute(ctx, input, key) {
    if (moneyAccountCreateStep(input) !== "review")
      refuse("Answer the account questions first.")
    const info = await current(ctx, input)
    const name = input.name ?? refuse("Name the account.")
    const kind = input.kind ?? refuse("Choose the account type.")
    const actor = {
      tenantId: info.scope.tenantId,
      actorUserId: info.scope.userId,
    }
    const startsAt = info.options.book?.startsAt ?? new Date()
    const bookId =
      info.options.book?.id ??
      (await createReviewedNewBook(ctx, actor, startsAt)).id
    await ctx.db
      .$queryRaw`SELECT id FROM "FinanceBook" WHERE id = ${bookId} FOR UPDATE`
    // Names are rechecked under the Book lock.
    const locked = await moneyAccountCreateOptions(ctx)
    assertOpeningAllowed(locked, input)
    const purpose = kind === "CASH" ? "CASH" : "BANK"
    const exact = locked.accounts.find((row) => sameName(row.name, name))
    if (
      exact &&
      (info.options.book ||
        kind === "MOBILE_MONEY" ||
        !(await isReviewedNewBookDefault(ctx, {
          bookId,
          accountId: exact.id,
          purpose,
        })))
    )
      refuse("That account now exists. Choose a new name and review again.")
    const account =
      exact ??
      (await createFinanceMoneyAccountInTransaction(ctx.db, {
        ...actor,
        bookId,
        code: `CHAT_${createHash("sha256").update(key).digest("hex").slice(0, 20)}`,
        name,
        purpose,
        ...(kind === "MOBILE_MONEY" ? { mobileMoney: true } : {}),
      }))
    if (kind !== "CASH")
      // Merchant-entered details; the holder stays unset (never provider-verified).
      await ctx.db.financeAccount.update({
        where: { id: account.id },
        data: {
          bankName: input.bankName ?? null,
          bankAccountNumber: input.accountNumber ?? null,
        },
      })
    const opening = input.openingBalanceMinor ?? 0
    if (opening > 0) {
      const result = await recordFinanceMoneyMovementInTransaction(ctx.db, {
        ...actor,
        storeId: info.scope.storeId,
        bookId,
        accountId: account.id,
        kind: "OPENING_BALANCE",
        amountMinor: String(opening),
        description: "Opening balance",
        effectiveAt: startsAt,
        clientCommandId: key,
      })
      z.object({ entryId: z.string().min(1) }).parse(result)
    }
    const bank =
      kind === "CASH"
        ? "Cash"
        : [
            input.bankName,
            input.accountNumber ? maskAccountNumber(input.accountNumber) : "",
          ]
            .filter(Boolean)
            .join(" ")
    return {
      kind: "finance_money_account" as const,
      recordId: account.id,
      bookId,
      title: `${name} added`,
      detail: [
        `${moneyAccountCreatedText(input, locked.currencyCode)} ${bank}${kind === "MOBILE_MONEY" ? " · Mobile money" : ""}.`,
        // The carried move (21j) is offered, never recorded here.
        moneyAccountMoveOffer(input, locked.currencyCode),
      ]
        .filter(Boolean)
        .join(" "),
    }
  },
} satisfies GeneralActionAdapter<MoneyAccountCreate>
