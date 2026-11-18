import { createHash } from "node:crypto"
import {
  type GeneralReviewPresentation,
  type SimpleTransfer,
  belowZeroQuestion,
  belowZeroReviewLine,
  generalMoney,
  generalReviewPresentationSchema,
  moneyDateLabel,
  normalizedSaleName,
  receiptDate,
  receiptSourceLine,
  similarSaleNames,
  simpleTransferQuestion,
  simpleTransferStep,
} from "@ewatrade/assistant/general/contracts"
import { listAssistantAttachments } from "@ewatrade/db/assistant-attachments"
import {
  assertFinancePostingDate,
  createFinanceMoneyAccountInTransaction,
  getFinanceMoneyMovementReview,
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
import { generalReviewTime } from "./general-review-time"
import { proposalDigest } from "./proposal-security"
function refuse(message: string): never {
  throw new TRPCError({ code: "BAD_REQUEST", message })
}
export async function simpleTransferOptions(ctx: GeneralTransactionContext) {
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
    },
  })
  if (!book) refuse("Set up Finance first.")
  const accounts = await ctx.db.financeAccount.findMany({
    where: {
      bookId: book.id,
      kind: "ASSET",
      purpose: { in: ["CASH", "BANK", "CLEARING"] },
      archivedAt: null,
    },
    select: { id: true, name: true, purpose: true },
    orderBy: { code: "asc" },
    take: 200,
  })
  return {
    book,
    bookId: book.id,
    currencyCode: book.currencyCode,
    startsAt: book.startsAt,
    closedThrough: book.closedThrough,
    accounts,
  }
}
const movement = (
  ctx: GeneralTransactionContext,
  input: SimpleTransfer,
  toId: string,
) => ({
  tenantId: requireGeneralScope(ctx).tenantId,
  actorUserId: requireGeneralScope(ctx).userId,
  storeId: requireGeneralScope(ctx).storeId,
  bookId: input.bookId ?? refuse("Review the Finance Book again."),
  accountId: input.fromMoneyAccountId ?? refuse("Choose a source account."),
  destinationAccountId: toId,
  kind: "TRANSFER" as const,
  amountMinor: String(input.amountMinor),
  description: input.note || "Money moved",
  effectiveAt: new Date(
    input.effectiveAt ?? refuse("Review the posting date."),
  ),
})
async function current(ctx: GeneralTransactionContext, input: SimpleTransfer) {
  const scope = requireGeneralScope(ctx)
  const options = await simpleTransferOptions(ctx)
  if (input.bookId && input.bookId !== options.bookId)
    refuse("Choose accounts from this business.")
  const from = options.accounts.find((a) => a.id === input.fromMoneyAccountId)
  const to = options.accounts.find((a) => a.id === input.toMoneyAccountId)
  if ((input.fromMoneyAccountId && !from) || (input.toMoneyAccountId && !to))
    refuse("Choose an active account from this business.")
  if (from && to && from.id === to.id)
    refuse("Choose a different destination account.")
  const newAccount = input.newToAccount
  if (newAccount) {
    if (
      input.toMoneyAccountId ||
      normalizedSaleName(newAccount.name) !==
        normalizedSaleName(input.toAccountName ?? "")
    )
      refuse("Review the destination account again.")
    if (
      options.accounts.some(
        (a) =>
          normalizedSaleName(a.name) === normalizedSaleName(newAccount.name),
      )
    )
      refuse("That destination now exists. Choose it and review again.")
  }
  if (input.effectiveAt)
    assertFinancePostingDate({
      effectiveAt: new Date(input.effectiveAt),
      startsAt: options.startsAt,
      closedThrough: options.closedThrough,
      now: new Date(),
    })
  const files = await listAssistantAttachments(
    ctx.db,
    scope,
    input.attachmentIds,
  )
  if (
    files.length !== input.attachmentIds.length ||
    files.some(
      (f) =>
        !f.messageId ||
        f.kind !== "IMAGE" ||
        f.status !== "READY" ||
        !f.storagePath ||
        f.retentionUntil.getTime() <= Date.now(),
    )
  )
    refuse("Attach that image again or remove it.")
  const review =
    simpleTransferStep(input) === "review" && to
      ? await getFinanceMoneyMovementReview(ctx.db, movement(ctx, input, to.id))
      : null
  // A new negative (or another account or amount than acknowledged) needs Record anyway again.
  const belowZero =
    simpleTransferStep(input) === "review" && from
      ? await moneyBelowZero(ctx, options.bookId, {
          accountId: from.id,
          amountMinor: input.amountMinor,
          belowZero: input.belowZero,
        })
      : { warning: undefined, needsAnswer: false }
  return {
    scope,
    options,
    from,
    to,
    belowZero,
    target: {
      id: options.bookId,
      revision: proposalDigest({
        options,
        from,
        to,
        review,
        needsRecordAnyway: belowZero.needsAnswer,
        files: files.map((f) => ({ id: f.id, digest: f.contentDigest })),
      }),
    },
  }
}
/** Refuses a save that newly takes the source below zero, with the same warning. */
function assertBelowZeroAnswered(
  info: Awaited<ReturnType<typeof current>>,
  input: SimpleTransfer,
) {
  const warning = info.belowZero.warning
  if (info.belowZero.needsAnswer && warning)
    refuse(
      `${belowZeroQuestion(warning, { accountName: info.from?.name ?? input.fromAccountName ?? "This account", currencyCode: info.options.currencyCode }).question} Reply Record anyway or Change account.`,
    )
}
export async function validateTransferAttachmentConversation(
  ctx: GeneralTransactionContext,
  input: SimpleTransfer,
  conversationId: string,
) {
  const files = await listAssistantAttachments(
    ctx.db,
    requireGeneralScope(ctx),
    input.attachmentIds,
  )
  if (files.some((f) => f.conversationId !== conversationId))
    refuse("Use an image sent in this chat.")
}
/** Complete display facts from this adapter's authorized current review, without clipping. */
export function simpleTransferReviewPresentation(
  input: SimpleTransfer,
  facts: {
    businessName: string
    storeName: string
    currencyCode: string
    timezone: string
    from?: { name: string; purpose: string }
    to?: { name: string; purpose: string }
    /** "Main bank: ₦1,240,000.00 → ₦1,250,000.00", when read. */
    balances?: string[]
    /** "⚠️ Below zero: Cash till Surulere goes to −₦3,800.00" after Record anyway. */
    warning?: string
  },
): GeneralReviewPresentation | undefined {
  if (
    simpleTransferStep(input) !== "review" ||
    !input.effectiveAt ||
    !facts.timezone ||
    !facts.from ||
    (!facts.to && !input.newToAccount)
  )
    return undefined
  const presentation: GeneralReviewPresentation = {
    summary: {
      party: "Money transfer",
      context: "Record a transfer already made between business accounts.",
      amount: generalMoney(input.amountMinor ?? 0, facts.currencyCode),
      amountLabel: "Transferred",
    },
    facts: [
      {
        label: "Date",
        value: moneyDateLabel(input.effectiveAt, facts.timezone),
      },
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
        title: "Transfer details",
        rows: [
          {
            label: "Book",
            value: `${facts.businessName} · ${facts.currencyCode}`,
            detail: "Existing Book",
          },
          { label: "Store", value: facts.storeName },
          {
            label: "Source account",
            value: facts.from.name,
            detail: `Existing ${facts.from.purpose} account`,
          },
          {
            label: "Destination account",
            value: facts.to?.name ?? input.newToAccount?.name ?? "",
            detail: facts.to
              ? `Existing ${facts.to.purpose} account`
              : `Create ${input.newToAccount?.kind} account when recorded`,
          },
        ],
        note: `Summary: ${input.note || "None"}`,
      },
      ...(input.receipt
        ? [
            {
              title: "Receipt",
              rows: receiptTransferLines(
                input,
                facts.to?.name,
                facts.timezone,
              ).map((line) => ({
                label: "Receipt",
                value: line.slice(0, 240),
              })),
            },
          ]
        : []),
      ...(facts.balances?.length
        ? [
            {
              title: "Balances",
              rows: facts.balances.map((line) => {
                const [label = "", value = ""] = line.split(/: (.*)/s)
                return { label, value }
              }),
            },
          ]
        : []),
    ],
    note: "Bookkeeping only: records an already-made transfer. Recording this does not send money between bank accounts.",
  }
  const parsed = generalReviewPresentationSchema.safeParse(presentation)
  return parsed.success ? parsed.data : undefined
}
/**
 * 21q/21r: who the receipt named and where the facts came from:
 * "OKAFOR ADAEZE at Zenith ··5678 is your Zenith Main.", the receipt's own
 * time when the caption moved the day, and "Read from the receipt."
 */
function receiptTransferLines(
  input: SimpleTransfer,
  toName: string | undefined,
  timezone: string,
) {
  const receipt = input.receipt
  if (!receipt) return []
  const party = [receipt.party, receipt.account].filter(Boolean).join(" at ")
  const to = toName ?? input.toAccountName
  const date = input.effectiveAt
    ? receiptDate(receipt, input.effectiveAt, timezone).receipt
    : undefined
  return [
    ...(party && to ? [`${party} is your ${to}.`] : []),
    ...(date ? [`${date}.`] : []),
    receiptSourceLine(receipt),
  ]
}
/** Both accounts' recorded balances before → after this move. */
async function transferBalances(
  ctx: GeneralTransactionContext,
  input: SimpleTransfer,
  currencyCode: string,
) {
  if (!input.fromMoneyAccountId || !input.toMoneyAccountId) return []
  const amount = BigInt(input.amountMinor ?? 0)
  const before = await moneyAccountBalances(ctx, input.bookId, [
    input.fromMoneyAccountId,
    input.toMoneyAccountId,
  ])
  return [
    balanceChangeLine(
      input.fromAccountName ?? "From",
      before.get(input.fromMoneyAccountId) ?? 0n,
      -amount,
      currencyCode,
    ),
    balanceChangeLine(
      input.toAccountName ?? "To",
      before.get(input.toMoneyAccountId) ?? 0n,
      amount,
      currencyCode,
    ),
  ]
}
export const simpleTransferRecord = {
  stale: "The accounts or posting period changed. Review again.",
  unavailable: "Check the amount and accounts, then review again.",
  async prepare(ctx, input) {
    const options = await simpleTransferOptions(ctx)
    let draft = {
      ...input,
      bookId: options.bookId,
      effectiveAt: input.effectiveAt ?? new Date().toISOString(),
    }
    // A summary answers the one-time question.
    if (draft.note) draft.summaryPrompt = undefined
    if (new Date(draft.effectiveAt).getTime() > Date.now())
      refuse("Transfers can't be dated after today.")
    if (new Date(draft.effectiveAt) < options.startsAt) {
      if (
        draft.effectiveAt.slice(0, 10) ===
        options.startsAt.toISOString().slice(0, 10)
      )
        draft.effectiveAt = options.startsAt.toISOString()
      else refuse("Choose a date on or after bookkeeping started.")
    }
    for (const side of ["from", "to"] as const) {
      const nameKey = side === "from" ? "fromAccountName" : "toAccountName"
      const idKey = side === "from" ? "fromMoneyAccountId" : "toMoneyAccountId"
      if (draft[idKey] && !options.accounts.some((a) => a.id === draft[idKey]))
        refuse("Choose an active account from this business.")
      const exact = draft[idKey]
        ? options.accounts.find((a) => a.id === draft[idKey])
        : options.accounts.find(
            (a) =>
              normalizedSaleName(a.name) ===
              normalizedSaleName(draft[nameKey] ?? ""),
          )
      const cash =
        normalizedSaleName(draft[nameKey] ?? "") === "cash"
          ? options.accounts.filter((a) => a.purpose === "CASH")
          : []
      const matched = exact ?? (cash.length === 1 ? cash[0] : undefined)
      if (matched) {
        draft = { ...draft, [idKey]: matched.id, [nameKey]: matched.name }
        if (side === "to") draft.newToAccount = undefined
      } else if (
        side === "to" &&
        draft.toAccountName &&
        !similarSaleNames(draft.toAccountName, options.accounts).length &&
        !draft.newToAccount
      )
        draft.newToAccount = {
          name: draft.toAccountName,
          kind: /\bcash\b/i.test(draft.toAccountName) ? "CASH" : "BANK",
        }
    }
    // Warn once when the source's recorded balance would go below zero.
    draft.belowZero = (
      await moneyBelowZero(ctx, draft.bookId, {
        accountId: draft.fromMoneyAccountId,
        amountMinor: draft.amountMinor,
        belowZero: draft.belowZero,
      })
    ).warning
    return Object.fromEntries(
      Object.entries(draft).filter(([, value]) => value !== undefined),
    ) as typeof draft
  },
  async validate(ctx, input, lock) {
    if (lock && simpleTransferStep(input) !== "review")
      refuse("Enter the amount and both accounts first.")
    const info = await current(ctx, input)
    if (lock) assertBelowZeroAnswered(info, input)
    return info.target
  },
  async review(ctx, input) {
    const info = await current(ctx, input)
    const step = simpleTransferStep(input)
    const book = await ctx.db.financeBook.findFirst({
      where: { id: info.options.bookId, tenantId: info.scope.tenantId },
      select: { timezone: true },
    })
    if (!book) refuse("Review the Finance Book again.")
    const name = step === "from" ? input.fromAccountName : input.toAccountName
    const all = info.options.accounts.filter(
      (a) => step !== "to" || a.id !== input.fromMoneyAccountId,
    )
    const close = name ? similarSaleNames(name, all) : all
    const choices = (
      step === "from" || step === "to" ? (close.length ? close : all) : []
    )
      .slice(0, 8)
      .map((a) => ({ label: a.name, text: `Use ${step} account: ${a.id}` }))
    if (step === "to" && input.toAccountName)
      choices.push({
        label: `Create ${input.toAccountName}`,
        text: "Create destination account",
      })
    const summary =
      step === "summary" || step === "balance"
        ? simpleTransferQuestion(input, {
            currencyCode: info.options.currencyCode,
          })
        : undefined
    const warning =
      step === "review" && input.belowZero?.acknowledged
        ? belowZeroReviewLine(
            input.belowZero,
            input.fromAccountName ?? info.from?.name ?? "From",
            info.options.currencyCode,
          )
        : undefined
    const balances =
      step === "review" && input.amountMinor !== undefined
        ? await transferBalances(ctx, input, info.options.currencyCode)
        : []
    return {
      target: info.target,
      question:
        step === "amount"
          ? "How much?"
          : step === "from"
            ? "From which account?"
            : step === "to"
              ? "To which account?"
              : summary?.question,
      choices: summary?.choices ?? choices,
      lines: [
        input.amountMinor === undefined
          ? "Amount pending"
          : `${generalMoney(input.amountMinor, info.options.currencyCode)} from ${input.fromAccountName ?? "an account"} to ${input.toAccountName ?? "an account"}${input.newToAccount ? " (new account)" : ""}`,
        input.effectiveAt
          ? `${moneyDateLabel(input.effectiveAt, book.timezone)} · ${generalReviewTime(input.effectiveAt, book.timezone)} · recorded by you`
          : "Posting date pending",
        ...(input.note ? [`Summary: ${input.note}`] : []),
        ...balances,
        ...(warning ? [warning] : []),
        ...receiptTransferLines(input, info.to?.name, book.timezone),
      ],
      presentation: simpleTransferReviewPresentation(input, {
        businessName: ctx.tenantContext.tenant.name,
        storeName: ctx.tenantContext.activeStore?.name ?? "",
        currencyCode: info.options.currencyCode,
        timezone: book.timezone,
        from: info.from,
        to: info.to,
        balances,
        warning,
      }),
    }
  },
  async execute(ctx, input, key) {
    if (simpleTransferStep(input) !== "review")
      refuse("Enter the amount and both accounts first.")
    const info = await current(ctx, input)
    assertBelowZeroAnswered(info, input)
    let toId = input.toMoneyAccountId
    if (!toId) {
      const newAccount =
        input.newToAccount ?? refuse("Choose a destination account.")
      await ctx.db
        .$queryRaw`SELECT id FROM "FinanceBook" WHERE id = ${info.options.bookId} FOR UPDATE`
      const options = await simpleTransferOptions(ctx)
      if (
        options.accounts.some(
          (a) =>
            normalizedSaleName(a.name) === normalizedSaleName(newAccount.name),
        )
      )
        refuse("That destination now exists. Review again.")
      toId = (
        await createFinanceMoneyAccountInTransaction(ctx.db, {
          tenantId: info.scope.tenantId,
          actorUserId: info.scope.userId,
          bookId: info.options.bookId,
          code: `CHAT_${createHash("sha256").update(normalizedSaleName(newAccount.name)).digest("hex").slice(0, 20)}`,
          name: newAccount.name,
          purpose: newAccount.kind,
        })
      ).id
    }
    const result = await recordFinanceMoneyMovementInTransaction(ctx.db, {
      ...movement(ctx, input, toId),
      clientCommandId: key,
    })
    const receipt = z.object({ entryId: z.string().min(1) }).parse(result)
    // New balances after this entry, read in the same transaction.
    const after = await moneyAccountBalances(ctx, info.options.bookId, [
      input.fromMoneyAccountId,
      toId,
    ])
    const money = (minor: bigint | undefined) =>
      minor === undefined ? "" : generalMoney(minor, info.options.currencyCode)
    const fromAfter = money(after.get(input.fromMoneyAccountId ?? ""))
    const toAfter = money(after.get(toId))
    return {
      kind: "finance_movement" as const,
      recordId: receipt.entryId,
      bookId: info.options.bookId,
      title: "Transfer recorded",
      detail: [
        `${generalMoney(input.amountMinor ?? 0, info.options.currencyCode)} from ${input.fromAccountName} to ${input.toAccountName}.`,
        input.note ? `Summary: ${input.note}.` : "",
        fromAfter && toAfter
          ? `${input.fromAccountName}: ${fromAfter} · ${input.toAccountName}: ${toAfter}.`
          : "",
      ]
        .filter(Boolean)
        .join(" "),
    }
  },
} satisfies GeneralActionAdapter<SimpleTransfer>
