import { whatsAppDraftCollectionReply } from "@ewatrade/assistant/channels/collection"
import {
  type PaymentOut,
  acknowledgeBelowZero,
  compactMoneyAccountCreate,
  compactPaymentOut,
  generalMoney,
  isAddSummaryReply,
  isAlreadySentReply,
  isChangeAccountReply,
  isMyAccountReply,
  isNotYetReply,
  isOwnMoneyAccountName,
  isRecordAnywayReply,
  isSkipSummaryReply,
  isSomeoneIPaidReply,
  moneyAccountCreateAction,
  moneyAccountCreateQuestion,
  moneyDateFact,
  paymentOutAction,
  paymentOutFactsFromText,
  paymentOutIntent,
  paymentOutNotSentText,
  paymentOutQuestion,
  paymentOutStep,
  paymentOutType,
  paymentOutTypeLabel,
  resolveMoneyDate,
} from "@ewatrade/assistant/general/contracts"
import { generalProposalWhere } from "@ewatrade/db/assistant-general"
import { TRPCError } from "@trpc/server"
import { isLinkedAssistantIdentity } from "./channel-principal"
import type { GeneralContext } from "./general-context"
import { assertGeneralAction, requireGeneralScope } from "./general-context"
import { moneyBookTimezone } from "./general-money-balances"
import { paymentOutOptions } from "./general-payment-out"
import {
  decideGeneralProposal,
  draftGeneralProposal,
  editGeneralProposal,
  generalProposalForApp,
} from "./general-proposals"
import { proposalDigest } from "./proposal-security"

const ACTION = "money_payment_out"
const decision = /^(?:proceed|confirm|go ahead|save|yes|cancel)[.!]?$/i

type Reply = {
  text: string
  proposalId?: string
  proposalSource?: { proposalId: string; revision: number; payloadHash: string }
}

/**
 * Money already paid to someone outside: "20,000 naira transfer to Alaja",
 * "20k sent to Alaja from Main bank yesterday", "paid Alaja 5k". A name that is
 * one of the business's accounts is left to the move handler. "move … to X"
 * asks whether X is an account; "send … to X" asks whether it already went.
 * Asks amount → recipient → paying account → Add a summary? → review.
 */
export async function handlePaymentOutChat(
  ctx: GeneralContext,
  input: {
    conversationId: string
    messageId: string
    text: string
    imageIds: string[]
    choice?: { proposalId: string; revision: number; text: string }
  },
): Promise<Reply | null> {
  const text = input.choice?.text ?? input.text.trim()
  const linked = isLinkedAssistantIdentity(ctx.session)
  // A channel confirmation must identify an exact delivered review outside this helper.
  if (
    linked &&
    /^(?:proceed|confirm|cancel|yes|go ahead|done|save(?: it| sale)?)[.!]*$/i.test(
      text.trim(),
    )
  )
    return null
  if (!text || input.imageIds.length) return null
  const scope = requireGeneralScope(ctx)
  const wording = paymentOutIntent(text)
  const proceeding = /^(?:proceed|confirm|go ahead|save|yes)[.!]?$/i.test(text)
  const latest = await ctx.db.assistantActionProposal.findFirst({
    where: {
      ...generalProposalWhere(scope),
      conversationId: input.conversationId,
      ...(input.choice ? { action: ACTION } : {}),
      status: { in: proceeding ? ["PENDING", "COMPLETED"] : ["PENDING"] },
      ...(!proceeding ? { expiresAt: { gt: new Date() } } : {}),
      ...(input.choice
        ? { id: input.choice.proposalId, revision: input.choice.revision }
        : {}),
    },
    orderBy: { createdAt: "desc" },
  })
  if (proceeding && latest?.action === ACTION && latest.status === "COMPLETED")
    return { text: "Already recorded.", proposalId: latest.id }
  const pending =
    latest?.action === ACTION && latest.status === "PENDING" ? latest : null
  if (input.choice && !pending) return null
  if (!wording && !pending) return null
  assertGeneralAction(ctx, ACTION)
  const currencyCode = ctx.tenantContext.tenant.currencyCode
  const ask = (draft: PaymentOut) =>
    paymentOutQuestion(draft, { currencyCode, channel: linked })?.question ?? ""
  const options = await paymentOutOptions(ctx)
  const facts = wording ? paymentOutFactsFromText(text) : undefined
  // One of the business's own accounts stays a move between accounts.
  if (
    facts?.recipientName &&
    isOwnMoneyAccountName(facts.recipientName, options.accounts)
  )
    return null
  const cancel = async (row: NonNullable<typeof pending>) =>
    decideGeneralProposal(ctx, {
      proposalId: row.id,
      revision: row.revision,
      decision: "cancel",
    })

  if (pending && !wording && decision.test(text)) {
    const draft = paymentOutAction.parse(pending.payload)
    const cancelling = /^cancel/i.test(text)
    if (!cancelling && paymentOutStep(draft) !== "review")
      return { text: ask(draft), proposalId: pending.id }
    if (linked) return null
    const app = generalProposalForApp(pending)
    let saved: Awaited<ReturnType<typeof decideGeneralProposal>>
    try {
      saved = await decideGeneralProposal(ctx, {
        proposalId: pending.id,
        revision: pending.revision,
        decision: cancelling ? "cancel" : "confirm",
        approvalToken: app.approvalToken,
      })
    } catch (error) {
      // The paying account newly goes below zero: prepare again, which asks once more.
      if (
        !(error instanceof TRPCError) ||
        !/would go below zero/.test(error.message)
      )
        throw error
      const asked = await editGeneralProposal(ctx, {
        proposalId: pending.id,
        revision: pending.revision,
        payload: draft,
      })
      return {
        text: ask(paymentOutAction.parse(asked.payload)),
        proposalId: pending.id,
      }
    }
    if (saved.status === "CANCELLED")
      return { text: "Cancelled. Nothing was changed.", proposalId: pending.id }
    return {
      text: saved.receipt
        ? `${saved.receipt.title}. ${saved.receipt.detail}`
        : "Recorded.",
      proposalId: pending.id,
    }
  }

  const timezone = await moneyBookTimezone(ctx)
  /** A date word, or `future` / `vague` for the caller to handle. */
  const dateFrom = (value: string) => {
    const fact = moneyDateFact(value)
    if (!fact) return undefined
    if (fact.kind === "vague") return "vague" as const
    const resolved = resolveMoneyDate(fact, timezone)
    return "future" in resolved ? ("future" as const) : resolved.effectiveAt
  }

  let draft: PaymentOut
  if (wording && facts) {
    // A new request: who it went to decides the first question.
    const date = dateFrom(text)
    if (date === "vague") return null
    draft = compactPaymentOut(
      paymentOutAction.parse({
        action: ACTION,
        ...facts,
        ...(date && date !== "future" ? { effectiveAt: date } : {}),
      }),
    )
    draft.ask =
      wording === "send"
        ? "sent"
        : wording === "move"
          ? "who"
          : date === "future"
            ? "date"
            : facts.summary
              ? undefined
              : "summary"
  } else if (pending) {
    draft = paymentOutAction.parse(pending.payload)
    const step = paymentOutStep(draft)
    const afterQuestion = (next: PaymentOut): PaymentOut => ({
      ...next,
      ask: next.summary ? undefined : "summary",
    })
    if (step === "sent" && isAlreadySentReply(text))
      draft = afterQuestion(draft)
    else if (
      (step === "sent" && isNotYetReply(text)) ||
      (step === "date" && /^not\s+sent(?:\s+yet)?[.!]?$/i.test(text))
    ) {
      await cancel(pending)
      return {
        text: paymentOutNotSentText(draft, linked),
        proposalId: pending.id,
      }
    } else if (step === "who" && isSomeoneIPaidReply(text))
      draft = afterQuestion(draft)
    else if (step === "who" && isMyAccountReply(text)) {
      // "My account": add it as a new account (the create flow, name filled
      // in), carrying the move so it's offered once the account is added.
      await cancel(pending)
      assertGeneralAction(ctx, "money_account_create")
      const created = await draftGeneralProposal(
        ctx,
        input.conversationId,
        compactMoneyAccountCreate(
          moneyAccountCreateAction.parse({
            action: "money_account_create",
            name: draft.recipientName,
            kind: "BANK",
            ...(draft.amountMinor !== undefined
              ? {
                  thenMove: {
                    amountMinor: draft.amountMinor,
                    ...(draft.fromAccountName
                      ? { fromAccountName: draft.fromAccountName }
                      : {}),
                    ...(draft.fromMoneyAccountId
                      ? { fromMoneyAccountId: draft.fromMoneyAccountId }
                      : {}),
                    ...(draft.summary ? { note: draft.summary } : {}),
                    ...(draft.effectiveAt
                      ? { effectiveAt: draft.effectiveAt }
                      : {}),
                  },
                }
              : {}),
          }),
        ),
      )
      const proposalId = created.proposalId
      const account = moneyAccountCreateAction.parse(created.payload)
      const next = moneyAccountCreateQuestion(account)?.question ?? ""
      return {
        text: `${linked ? `💰 *${draft.recipientName}*` : draft.recipientName} will be added as your account.\n\n${next}`,
        proposalId,
        proposalSource: {
          proposalId,
          revision: created.revision,
          payloadHash: proposalDigest(created.payload),
        },
      }
    } else if (
      (step === "balance" || step === "review") &&
      isRecordAnywayReply(text)
    )
      draft = {
        ...draft,
        belowZero: acknowledgeBelowZero(draft.belowZero, {
          accountId: draft.fromMoneyAccountId,
          amountMinor: draft.amountMinor,
        }),
      }
    else if (
      (step === "balance" || step === "review") &&
      isChangeAccountReply(text)
    )
      draft = {
        ...draft,
        fromMoneyAccountId: undefined,
        fromAccountName: undefined,
        belowZero: undefined,
      }
    else if (step === "date") {
      const date = /^today[.!]?$/i.test(text)
        ? dateFrom("today")
        : dateFrom(text)
      if (!date || date === "vague") return null
      if (date !== "future")
        draft = afterQuestion({ ...draft, effectiveAt: date })
    } else if (step === "summary" && draft.ask === "summary_text")
      draft = isSkipSummaryReply(text)
        ? { ...draft, ask: undefined }
        : { ...draft, summary: text.slice(0, 200), ask: undefined }
    else if (step === "summary" && isAddSummaryReply(text))
      draft = { ...draft, ask: "summary_text" }
    else if (step === "summary" && isSkipSummaryReply(text))
      draft = { ...draft, ask: undefined }
    else {
      const picked = text.match(
        /^Use (from account|expense category):\s*(\S+)$/i,
      )
      const corrections = paymentOutFactsFromText(text)
      const date = dateFrom(text)
      if (date === "vague") return null
      if (date === "future")
        return {
          text: `Payments can't be dated after today. ${ask(draft)}`.trim(),
          proposalId: pending.id,
        }
      if (picked?.[1]?.toLowerCase() === "from account") {
        const account = options.accounts.find((a) => a.id === picked[2])
        if (!account) return null
        draft = {
          ...draft,
          fromMoneyAccountId: account.id,
          fromAccountName: account.name,
        }
      } else if (picked) {
        const category = options.categories.find((a) => a.id === picked[2])
        if (!category) return null
        draft = {
          ...draft,
          type: "EXPENSE",
          expenseCategoryId: category.id,
          categoryName: category.name,
        }
      } else if (Object.keys(corrections).length || date) {
        if (
          corrections.recipientName &&
          isOwnMoneyAccountName(corrections.recipientName, options.accounts)
        )
          return {
            text: `${corrections.recipientName} is one of your accounts. Send it as a move, like move 20k from Main bank to ${corrections.recipientName}.`,
            proposalId: pending.id,
          }
        if (
          corrections.fromAccountName &&
          corrections.fromAccountName !== draft.fromAccountName
        )
          draft.fromMoneyAccountId = undefined
        // Changing to Expense asks which category, as in the Workshop list.
        if (corrections.type === "EXPENSE" && !corrections.categoryName)
          draft = {
            ...draft,
            expenseCategoryId: undefined,
            categoryName: undefined,
          }
        if (corrections.categoryName) draft.expenseCategoryId = undefined
        draft = {
          ...draft,
          ...corrections,
          ...(date ? { effectiveAt: date } : {}),
        }
      } else if (step === "summary" && /^[\p{L}][^\n]{0,199}$/u.test(text))
        draft = { ...draft, summary: text, ask: undefined }
      else if (step === "amount") {
        const amount = paymentOutFactsFromText(`amount ${text}`).amountMinor
        if (amount === undefined) return null
        draft.amountMinor = amount
      } else if (
        (step === "from" || step === "recipient" || step === "category") &&
        /^[\p{L}][\p{L}\p{N} .’'&()-]{0,159}$/u.test(text)
      ) {
        if (step === "from")
          draft = {
            ...draft,
            fromAccountName: text,
            fromMoneyAccountId: undefined,
          }
        else if (step === "category")
          draft = { ...draft, categoryName: text, expenseCategoryId: undefined }
        else {
          if (isOwnMoneyAccountName(text, options.accounts))
            return {
              text: `${text} is one of your accounts. Send it as a move, like move 20k from Main bank to ${text}.`,
              proposalId: pending.id,
            }
          draft = { ...draft, recipientName: text }
        }
      } else return null
    }
  } else return null

  draft = compactPaymentOut(draft)
  const result = pending
    ? await editGeneralProposal(ctx, {
        proposalId: pending.id,
        revision: pending.revision,
        payload: draft,
      })
    : await draftGeneralProposal(ctx, input.conversationId, draft)
  const proposalId = "proposalId" in result ? result.proposalId : result.id
  const prepared = paymentOutAction.parse(result.payload)
  const reviewing = paymentOutStep(prepared) === "review"
  return {
    text: !reviewing
      ? ask(prepared)
      : linked
        ? whatsAppDraftCollectionReply(prepared, currencyCode)
        : `Record ${generalMoney(prepared.amountMinor ?? 0, currencyCode)} paid to ${prepared.recipientName} from ${prepared.fromAccountName} (${paymentOutTypeLabel[paymentOutType(prepared)]})${prepared.summary ? ` for ${prepared.summary}` : ""}? Confirm or change anything.`,
    proposalId,
    proposalSource: {
      proposalId,
      revision: result.revision,
      payloadHash: proposalDigest(result.payload),
    },
  }
}
