import { capabilityForAction } from "@ewatrade/assistant/capabilities/manifest"
import {
  telegramAssistantInstructions,
  whatsAppAssistantInstructions,
} from "@ewatrade/assistant/channels/instructions"
import {
  isPlainAccountBalanceRequest,
  moneyAccountTransactionsRequest,
  paymentOutIntent,
} from "@ewatrade/assistant/general/contracts"
import { isCatalogOrderPreparationIntent } from "@ewatrade/assistant/general/order-preparation"
import {
  generalInstructions,
  generalLocalNow,
} from "@ewatrade/assistant/general/prompt"
import type { listAssistantMessages } from "@ewatrade/db/assistant"
import type { listAssistantAttachments } from "@ewatrade/db/assistant-attachments"
import {
  type LanguageModelUsage,
  type ModelMessage,
  ToolLoopAgent,
  type UIMessageStreamWriter,
  stepCountIs,
} from "ai"
import { channelDraftQuestion } from "./channel-draft-question"
import {
  isLinkedAssistantIdentity,
  isLinkedWhatsAppIdentity,
} from "./channel-principal"
import { hasCurrentWhatsAppEdit } from "./channel-proposal-edit"
import { streamGeneralReply } from "./general-announced-action"
import {
  type GeneralContext,
  canUseCapability,
  supportsGeneralCapability,
} from "./general-context"
import { hasCurrentTelegramEdit } from "./general-current-draft"
import { handleMoneyAccountCreateChat } from "./general-money-account-create-chat"
import { handlePaymentOutChat } from "./general-payment-out-chat"
import { generalProposalReferencePart } from "./general-persistence"
import {
  handleReceiptChat,
  handleReceiptFollowUp,
} from "./general-receipt-chat"
import { handleSimpleExpenseChat } from "./general-simple-expense-chat"
import { handleSimpleMoneyInChat } from "./general-simple-money-in-chat"
import { handleSimpleSaleChat } from "./general-simple-sale-chat"
import { handleSimpleTransferChat } from "./general-simple-transfer-chat"
import { createGeneralTools } from "./general-tools"
import type {
  GeneralTurnInput,
  GeneralUIMessage,
} from "./general-turn-contract"
import type { ResolvedAssistantModel } from "./model-resolution"
import {
  isConnectedPayoutRequest,
  isPayoutAmountReply,
  payoutModelMessages,
} from "./payout-draft-turn"

type GeneralTurnExecution = {
  ctx: GeneralContext
  body: GeneralTurnInput
  model: ResolvedAssistantModel
  conversationId: string
  runId: string
  budget: { remainingRequests: number }
  textParts: Array<{ type: "text"; text: string }>
  attachments: Awaited<ReturnType<typeof listAssistantAttachments>>
  stored: Awaited<ReturnType<typeof listAssistantMessages>>
  messages: ModelMessage[]
  writer: UIMessageStreamWriter<GeneralUIMessage>
  signal: AbortSignal
  onUsage: (usage: LanguageModelUsage, stepCount: number) => void
}

/** Reuses the same deterministic fast paths and model/tools across transports. */
export async function executeGeneralTurn({
  ctx,
  body,
  model,
  conversationId,
  runId,
  budget,
  textParts,
  attachments,
  stored,
  messages,
  writer,
  signal,
  onUsage,
}: GeneralTurnExecution) {
  const messageText = textParts.map((part) => part.text).join("\n")
  const payoutTurn =
    !body.saleChoice &&
    (isConnectedPayoutRequest(messageText) ||
      isPayoutAmountReply(messageText, messages))
  writer.write({
    type: "data-general-run",
    data: {
      runId,
      remainingRequests: budget.remainingRequests,
      repliesUnlimited: true,
    },
    transient: true,
  })
  const tools = createGeneralTools(
    ctx,
    conversationId,
    (proposalId, source) => {
      writer.write({
        type: "data-general-proposal",
        data: { proposalId },
        transient: true,
      })
      const reference = generalProposalReferencePart(proposalId, source)
      if (reference) writer.write(reference)
    },
    (answer) => writer.write({ type: "data-general-answer", data: answer }),
    runId,
    payoutTurn,
  )
  const balanceRead = tools.readMoneyAccountBalances
  if (
    !body.saleChoice &&
    !attachments.length &&
    isPlainAccountBalanceRequest(
      textParts.map((part) => part.text).join("\n"),
    ) &&
    balanceRead?.execute
  ) {
    // Reuse the gated tool and its fresh authority checks, not a second balance reader.
    const result = await balanceRead.execute(
      {},
      { toolCallId: `balance_${runId}`, messages: [] },
    )
    const available =
      result &&
      typeof result === "object" &&
      "status" in result &&
      result.status === "available"
    writer.write({ type: "text-start", id: "balance-reply" })
    writer.write({
      type: "text-delta",
      id: "balance-reply",
      delta: available
        ? "Here are your recorded balances."
        : "Account balances are unavailable for your current access or setup.",
    })
    writer.write({ type: "text-end", id: "balance-reply" })
    return
  }
  // "show Main bank transactions": the gated read owns it, like balances.
  const transactionsAccount =
    !body.saleChoice && !attachments.length
      ? moneyAccountTransactionsRequest(messageText)
      : undefined
  const transactionsRead = tools.readMoneyAccountTransactions
  if (transactionsAccount && transactionsRead?.execute) {
    const result = await transactionsRead.execute(
      { accountName: transactionsAccount },
      { toolCallId: `transactions_${runId}`, messages: [] },
    )
    const data =
      result &&
      typeof result === "object" &&
      "status" in result &&
      result.status === "available" &&
      "data" in result &&
      result.data &&
      typeof result.data === "object"
        ? (result.data as { found?: boolean; account?: string })
        : undefined
    writer.write({ type: "text-start", id: "transactions-reply" })
    writer.write({
      type: "text-delta",
      id: "transactions-reply",
      delta: !data
        ? "Account transactions are unavailable for your current access or setup."
        : data.found
          ? `Here are the latest transactions on ${data.account}.`
          : `You don't have an account called ${transactionsAccount}.`,
    })
    writer.write({ type: "text-end", id: "transactions-reply" })
    return
  }
  const simpleInput = {
    conversationId,
    messageId: body.message.id,
    text: messageText,
    choice: body.saleChoice,
    imageIds: attachments
      .filter((file) => file.kind === "IMAGE")
      .map((file) => file.id),
    history: stored,
  }
  const linked = isLinkedAssistantIdentity(ctx.session)
  const editingChannelDraft = isLinkedWhatsAppIdentity(ctx.session)
    ? await hasCurrentWhatsAppEdit(ctx)
    : await hasCurrentTelegramEdit(ctx)
  const channelConfirmation =
    linked &&
    /^(?:proceed|confirm|cancel|yes|go ahead|done|save(?: it| sale)?)[.!]*$/i.test(
      simpleInput.text.trim(),
    )
  // Transfer receipts (photo or PDF) are read, matched and drafted before the
  // simple money collectors; a reply to the receipt's question continues it.
  let receiptNote: string | undefined
  if (
    !body.saleChoice &&
    !payoutTurn &&
    !(linked && (channelConfirmation || editingChannelDraft))
  ) {
    const receipt = attachments.length
      ? await handleReceiptChat(ctx, {
          conversationId,
          text: simpleInput.text,
          attachments,
        })
      : await handleReceiptFollowUp(ctx, {
          conversationId,
          text: simpleInput.text,
        })
    if (receipt?.modelNote) receiptNote = receipt.modelNote
    else if (receipt) {
      if (receipt.proposalId)
        writer.write({
          type: "data-general-proposal",
          data: { proposalId: receipt.proposalId },
          transient: true,
        })
      if (receipt.proposalSource) {
        const reference = generalProposalReferencePart(
          receipt.proposalSource.proposalId,
          receipt.proposalSource,
        )
        if (reference) writer.write(reference)
      }
      if (linked) {
        const question =
          receipt.channelQuestion ??
          (receipt.proposalSource
            ? await channelDraftQuestion(ctx, receipt.proposalSource)
            : undefined)
        if (question)
          writer.write({ type: "data-channel-question", data: question })
      }
      writer.write({ type: "text-start", id: "receipt-reply" })
      writer.write({
        type: "text-delta",
        id: "receipt-reply",
        delta: receipt.text,
      })
      writer.write({ type: "text-end", id: "receipt-reply" })
      return
    }
  }
  // Creating an account wins over money-in ("add bank account …, 450k") and transfers.
  // A payment out to someone outside runs before moves (it hands own-account
  // names to them) and expenses ("paid Alaja 5k for fuel").
  const handlers = [
    ["money_account_create", handleMoneyAccountCreateChat],
    ["money_payment_out", handlePaymentOutChat],
    ["money_transfer_simple", handleSimpleTransferChat],
    ["expense_record_simple", handleSimpleExpenseChat],
    ["money_in_record", handleSimpleMoneyInChat],
    ["sale_record", handleSimpleSaleChat],
  ] as const
  const catalogOrder =
    !body.saleChoice &&
    !attachments.length &&
    !!tools.prepareOrder &&
    isCatalogOrderPreparationIntent(simpleInput.text)
  // Link requests use scoped lookup/proposal tools, even if a money collector
  // has an unfinished draft. Explicit choices and directed sale edits retain
  // their existing draft ownership.
  const paymentLinkRequest =
    !body.saleChoice &&
    !/^Continue sale [^:]+:/u.test(simpleInput.text) &&
    /\bpayment[\s-]+links?\b/iu.test(simpleInput.text)
  // "send 20k to Alaja" first asks whether it already went; an explicit
  // payout request ("payout", "now") goes straight to the payout form.
  const sendOrRecord =
    payoutTurn &&
    !/\b(?:payouts?|now|connected)\b/i.test(messageText) &&
    paymentOutIntent(messageText) === "send"
  for (const [action, handler] of catalogOrder ||
  paymentLinkRequest ||
  receiptNote
    ? []
    : payoutTurn
      ? sendOrRecord
        ? handlers.filter(([name]) => name === "money_payment_out")
        : []
      : handlers) {
    // Channel confirmations must be correlated to an exact server-issued review outside the model turn.
    if (
      linked &&
      (channelConfirmation ||
        editingChannelDraft ||
        !canUseCapability(ctx, capabilityForAction(action)))
    )
      continue
    // An installed app older than this draft's shape keeps the model's answer instead.
    if (!supportsGeneralCapability(ctx, capabilityForAction(action))) continue
    const reply = await handler(ctx, simpleInput)
    if (!reply) continue
    if (reply.proposalId)
      writer.write({
        type: "data-general-proposal",
        data: { proposalId: reply.proposalId },
        transient: true,
      })
    if (linked && "proposalSource" in reply && reply.proposalSource) {
      const reference = generalProposalReferencePart(
        reply.proposalSource.proposalId,
        reply.proposalSource,
      )
      if (reference) writer.write(reference)
      // A step question shows as text with its buttons or list in chat.
      const question = await channelDraftQuestion(ctx, reply.proposalSource)
      if (question)
        writer.write({ type: "data-channel-question", data: question })
    }
    writer.write({ type: "text-start", id: "sale-reply" })
    writer.write({ type: "text-delta", id: "sale-reply", delta: reply.text })
    writer.write({ type: "text-end", id: "sale-reply" })
    return
  }
  const agent = new ToolLoopAgent({
    model: model.model,
    instructions:
      generalInstructions({
        businessName: ctx.tenantContext.tenant.name,
        storeName: ctx.tenantContext.activeStore?.name ?? "Store",
        currencyCode:
          ctx.tenantContext.activeStore?.currencyCode ??
          ctx.tenantContext.tenant.currencyCode,
        role: ctx.tenantContext.membership.role,
        ...generalLocalNow(ctx.tenantContext.tenant.timezone ?? "Africa/Lagos"),
      }) +
      (linked
        ? isLinkedAssistantIdentity(ctx.session) &&
          ctx.session.channel === "telegram"
          ? telegramAssistantInstructions()
          : whatsAppAssistantInstructions()
        : "") +
      (receiptNote ? `\n\n${receiptNote}` : ""),
    tools,
    stopWhen: stepCountIs(6),
    maxOutputTokens: 2000,
    maxRetries: 1,
    providerOptions: model.providerOptions as never,
    onFinish: (event) => {
      onUsage(event.totalUsage, event.steps.length)
    },
  })
  await streamGeneralReply(
    agent,
    payoutModelMessages(messages, payoutTurn),
    writer,
    signal,
  )
}
