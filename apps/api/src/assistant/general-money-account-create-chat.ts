import { whatsAppDraftCollectionReply } from "@ewatrade/assistant/channels/collection"
import {
  applyMoneyAccountCreateReply,
  compactMoneyAccountCreate,
  generalMoney,
  isMoneyAccountCreateIntent,
  moneyAccountCreateAction,
  moneyAccountCreateLabel,
  moneyAccountCreateQuestion,
  moneyAccountCreateStep,
  moneyAccountFactsFromText,
  moneyAccountMoveOffer,
} from "@ewatrade/assistant/general/contracts"
import { generalProposalWhere } from "@ewatrade/db/assistant-general"
import { isLinkedAssistantIdentity } from "./channel-principal"
import type { GeneralContext } from "./general-context"
import { assertGeneralAction, requireGeneralScope } from "./general-context"
import { moneyAccountCreatedText } from "./general-money-account-create"
import {
  decideGeneralProposal,
  draftGeneralProposal,
  editGeneralProposal,
  generalProposalForApp,
} from "./general-proposals"
import { proposalDigest } from "./proposal-security"

const ACTION = "money_account_create"
const decision =
  /^(?:proceed|confirm|go ahead|save|yes|add account|cancel)[.!]?$/i

/**
 * "create bank account" → name → bank → number → current balance → review,
 * one question at a time. Runs before money-in and transfers so "add bank
 * account …, 450k" never becomes owner funds.
 */
export async function handleMoneyAccountCreateChat(
  ctx: GeneralContext,
  input: {
    conversationId: string
    messageId: string
    text: string
    imageIds: string[]
    choice?: { proposalId: string; revision: number; text: string }
  },
) {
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
  const intent = isMoneyAccountCreateIntent(text)
  const proceeding =
    /^(?:proceed|confirm|go ahead|save|yes|add account)[.!]?$/i.test(text)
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
    return { text: "Already added.", proposalId: latest.id }
  const pending =
    latest?.action === ACTION && latest.status === "PENDING" ? latest : null
  if (input.choice && !pending) return null
  if (!intent && !pending) return null
  assertGeneralAction(ctx, ACTION)
  const currency = ctx.tenantContext.tenant.currencyCode
  if (pending && decision.test(text)) {
    const draft = moneyAccountCreateAction.parse(pending.payload)
    const cancel = /^cancel/i.test(text)
    if (!cancel && moneyAccountCreateStep(draft) !== "review")
      return {
        text: moneyAccountCreateQuestion(draft, currency)?.question ?? "",
        proposalId: pending.id,
      }
    if (linked) return null
    const app = generalProposalForApp(pending)
    const saved = await decideGeneralProposal(ctx, {
      proposalId: pending.id,
      revision: pending.revision,
      decision: cancel ? "cancel" : "confirm",
      approvalToken: app.approvalToken,
    })
    const offer = moneyAccountMoveOffer(draft, currency)
    return {
      text:
        saved.status === "CANCELLED"
          ? "Cancelled. Nothing was changed."
          : `${moneyAccountCreatedText(draft, currency)}${offer ? `\n\n${offer}` : ""}`,
      proposalId: pending.id,
    }
  }
  let draft = moneyAccountCreateAction.parse(
    pending?.payload ?? { action: ACTION },
  )
  let lead: string | undefined
  if (intent) {
    // A new request starts the account again, keeping the open draft's card.
    draft = compactMoneyAccountCreate(
      moneyAccountCreateAction.parse({
        action: ACTION,
        ...moneyAccountFactsFromText(text),
      }),
    )
  } else {
    const applied = applyMoneyAccountCreateReply(draft, text)
    if (!applied) return null
    if (applied.ask && pending)
      return { text: applied.ask, proposalId: pending.id }
    draft = applied.draft
    lead = applied.lead
  }
  const result = pending
    ? await editGeneralProposal(ctx, {
        proposalId: pending.id,
        revision: pending.revision,
        payload: draft,
      })
    : await draftGeneralProposal(ctx, input.conversationId, draft)
  const proposalId = "proposalId" in result ? result.proposalId : result.id
  const prepared = moneyAccountCreateAction.parse(result.payload)
  const next =
    moneyAccountCreateStep(prepared) === "review"
      ? linked
        ? whatsAppDraftCollectionReply(prepared)
        : `Add ${moneyAccountCreateLabel(prepared)} with an opening balance of ${generalMoney(prepared.openingBalanceMinor ?? 0, currency)}? Confirm or change anything.`
      : (moneyAccountCreateQuestion(prepared, currency)?.question ?? "")
  return {
    text: lead ? `${lead}\n\n${next}` : next,
    proposalId,
    proposalSource: {
      proposalId,
      revision: result.revision,
      payloadHash: proposalDigest(result.payload),
    },
  }
}
