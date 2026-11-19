import {
  CHANNEL_QUESTION_MAX_CHOICES,
  type ChannelQuestion,
  channelQuestionSchema,
} from "@ewatrade/assistant/channels/draft-question"
import {
  type GeneralAction,
  generalActionSchema,
  generalMoney,
  moneyAccountCreateStep,
  paymentOutStep,
  simpleExpenseStep,
  simpleTransferStep,
} from "@ewatrade/assistant/general/contracts"
import type { GeneralContext } from "./general-context"
import { moneyAccountBalances } from "./general-money-balances"
import {
  generalProposalWithReview,
  inFreshGeneralTransaction,
} from "./general-proposals"

type Source = { proposalId: string; revision: number; payloadHash: string }

/** Family 21 drafts ask one question at a time in chat; others keep their app review. */
function questionStep(payload: GeneralAction) {
  switch (payload.action) {
    case "money_account_create":
      return moneyAccountCreateStep(payload)
    case "money_payment_out":
      return paymentOutStep(payload)
    case "money_transfer_simple":
      return simpleTransferStep(payload)
    case "expense_record_simple":
      // Only its below-zero warning is a single question with buttons.
      return simpleExpenseStep(payload) === "balance" ? "balance" : undefined
    default:
      return undefined
  }
}

/** A typed answer's Telegram ForceReply placeholder. */
function placeholder(payload: GeneralAction, step: string) {
  if (step === "amount") return "Amount"
  if (payload.action === "money_account_create")
    return step === "name"
      ? "Account name"
      : step === "balance"
        ? "Amount"
        : undefined
  if (payload.action === "money_payment_out")
    return step === "recipient"
      ? "Who was paid"
      : step === "summary" && payload.ask === "summary_text"
        ? "Summary"
        : undefined
  if (payload.action === "money_transfer_simple")
    return step === "summary" && payload.summaryPrompt === "adding"
      ? "Summary"
      : undefined
  return undefined
}

const accountChoice = /^Use (?:from|to) account:\s*(\S+)$/i

/**
 * The step question's WhatsApp/Telegram controls for the exact draft revision a
 * chat reply asked about, from the same `question`/`choices` the app shows as
 * pills. Undefined at review (the native review takes over) or for other drafts.
 */
export async function channelDraftQuestion(
  ctx: GeneralContext,
  source: Source,
): Promise<ChannelQuestion | undefined> {
  return inFreshGeneralTransaction(ctx, async (fresh) => {
    const row = await fresh.db.assistantActionProposal.findFirst({
      where: {
        id: source.proposalId,
        revision: source.revision,
        payloadHash: source.payloadHash,
        status: "PENDING",
      },
    })
    if (!row) return undefined
    const payload = generalActionSchema.safeParse(row.payload)
    if (!payload.success) return undefined
    const step = questionStep(payload.data)
    if (!step || step === "review") return undefined
    const proposal = await generalProposalWithReview(fresh, row)
    if (!proposal.question) return undefined
    const choices = (proposal.choices ?? []).slice(
      0,
      CHANNEL_QUESTION_MAX_CHOICES,
    )
    const accountIds = choices.flatMap(
      (choice) => accountChoice.exec(choice.text)?.[1] ?? [],
    )
    const bookId =
      "bookId" in payload.data && typeof payload.data.bookId === "string"
        ? payload.data.bookId
        : undefined
    const balances = accountIds.length
      ? await moneyAccountBalances(fresh, bookId, accountIds)
      : new Map<string, bigint>()
    const currency =
      fresh.tenantContext.activeStore?.currencyCode ??
      fresh.tenantContext.tenant.currencyCode
    const bank =
      payload.data.action === "money_account_create" && step === "bank"
    const question = {
      draft: source,
      ...(accountIds.length ? { grid: "account" as const } : {}),
      ...(bank ? { grid: "bank" as const } : {}),
      choices: choices.map((choice) => {
        const accountId = accountChoice.exec(choice.text)?.[1]
        const balance = accountId ? balances.get(accountId) : undefined
        return {
          title: choice.label.slice(0, 60),
          text: choice.text.slice(0, 300),
          ...(balance !== undefined
            ? { description: generalMoney(balance, currency) }
            : bank && choice.label === "Other bank"
              ? { description: "Type the name" }
              : {}),
          // "Cancel" on a step (21d) cancels exactly this draft revision.
          ...(choice.text === "Cancel" ? { cancel: true as const } : {}),
        }
      }),
      ...(!choices.length && placeholder(payload.data, step)
        ? { placeholder: placeholder(payload.data, step) }
        : {}),
    }
    const parsed = channelQuestionSchema.safeParse(question)
    return parsed.success ? parsed.data : undefined
  })
}
