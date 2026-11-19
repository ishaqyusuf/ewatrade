import { createHash } from "node:crypto"
import {
  type ChannelQuestion,
  savedChannelQuestion,
  whatsAppQuestionControls,
} from "@ewatrade/assistant/channels/draft-question"
import {
  WHATSAPP_REPLY_CHOICE_LIFETIME_MS,
  type WhatsAppReplyChoiceCommand,
  whatsAppReplyChoiceButtons,
  whatsAppReplyChoiceCommandSchema,
  whatsAppSavedReplyChoices,
} from "@ewatrade/assistant/channels/reply-choices"
import {
  WHATSAPP_WORKFLOW_RENDER_VERSION,
  whatsAppWorkflowEnabled,
} from "@ewatrade/assistant/channels/workflow"
import type { DbClient } from "../types"
import {
  type WhatsAppConversationPrincipal,
  resolveAssistantWhatsAppConversation,
} from "./conversations"
import { assistantWhatsAppAuthorityDigest } from "./execution"
import { workflowTrustedAppOrigin } from "./workflow-action-reviews"
import { renderAssistantWhatsAppWorkflowReply } from "./workflow-reply"

async function committedChoices(
  db: DbClient,
  input: { messageId: string; conversationId: string; userId: string },
) {
  const run = await db.assistantRun.findFirst({
    where: {
      status: "COMPLETED",
      actorUserId: input.userId,
      conversationId: input.conversationId,
      assistantMessageId: input.messageId,
      assistantMessage: {
        role: "assistant",
        conversationId: input.conversationId,
      },
    },
    select: { assistantMessage: { select: { parts: true } } },
  })
  return whatsAppSavedReplyChoices(run?.assistantMessage?.parts)
}
/** Delivery already checked the current binding/authority; no raw user text is used. */
export async function assistantWhatsAppReplyChoiceButtons(
  db: DbClient,
  input: {
    outboxId: string
    messageId: string
    conversationId: string
    userId: string
  },
) {
  const choices = await committedChoices(db, input)
  return choices ? whatsAppReplyChoiceButtons(input.outboxId, choices) : []
}
/**
 * Whether a step question still asks about the same thing: its draft is still
 * pending at the exact revision, or its receipt still waits on the same answer.
 */
export async function channelQuestionCurrent(
  db: DbClient,
  question: ChannelQuestion,
  scope: { conversationId: string; userId: string },
  now = new Date(),
) {
  if (question.draft) {
    const row = await db.assistantActionProposal.findFirst({
      where: {
        id: question.draft.proposalId,
        revision: question.draft.revision,
        payloadHash: question.draft.payloadHash,
        conversationId: scope.conversationId,
        actorUserId: scope.userId,
        status: "PENDING",
        expiresAt: { gt: now },
      },
      select: { id: true },
    })
    return Boolean(row)
  }
  if (!question.receipt) return false
  const row = await db.assistantReceiptRead.findFirst({
    where: {
      id: question.receipt.id,
      conversationId: scope.conversationId,
      actorUserId: scope.userId,
    },
    select: { status: true, outcome: true },
  })
  const outcome = row?.outcome
  return Boolean(
    row &&
      row.status === question.receipt.status &&
      outcome &&
      typeof outcome === "object" &&
      "kind" in outcome &&
      outcome.kind === question.receipt.kind,
  )
}

async function committedQuestion(
  db: DbClient,
  input: { messageId: string; conversationId: string; userId: string },
) {
  const run = await db.assistantRun.findFirst({
    where: {
      status: "COMPLETED",
      actorUserId: input.userId,
      conversationId: input.conversationId,
      assistantMessageId: input.messageId,
      assistantMessage: {
        role: "assistant",
        conversationId: input.conversationId,
      },
    },
    select: { assistantMessage: { select: { parts: true } } },
  })
  return savedChannelQuestion(run?.assistantMessage?.parts)
}

/** Buttons or a list for a step question that still asks about its exact draft. */
export async function assistantWhatsAppQuestionControls(
  db: DbClient,
  input: {
    outboxId: string
    messageId: string
    conversationId: string
    userId: string
    now?: Date
  },
) {
  const question = await committedQuestion(db, input)
  if (
    !question ||
    !(await channelQuestionCurrent(db, question, input, input.now))
  )
    return
  return whatsAppQuestionControls(input.outboxId, question)
}

/** The exact delivered last chunk of a GENERAL reply this binding was sent. */
async function sentReplySource(
  db: DbClient,
  principal: WhatsAppConversationPrincipal,
  command: WhatsAppReplyChoiceCommand,
  now: Date,
) {
  const current = await resolveAssistantWhatsAppConversation(db, principal, now)
  if (current.conversation.purpose !== "GENERAL") return
  const digest = await assistantWhatsAppAuthorityDigest(db, current)
  const source = await db.assistantWhatsAppOutbox.findFirst({
    where: {
      ...(command.sourceOutboxId ? { id: command.sourceOutboxId } : {}),
      phoneNumberId: principal.phoneNumberId,
      providerMessageId: command.replyToMessageId,
      state: { in: ["SENT", "DELIVERED", "READ"] },
      renderKind: "reply",
      authorityDigest: digest,
      inbox: {
        bindingId: principal.bindingId,
        kind: "TURN",
        state: "COMPLETED",
      },
      deliveryAttempts: {
        some: {
          state: "ACCEPTED",
          providerMessageId: command.replyToMessageId,
        },
      },
    },
    include: { inbox: { select: { sequence: true } } },
  })
  if (!source?.messageId || source.chunkIndex !== source.chunkCount - 1) return
  const newer = await db.assistantWhatsAppOutbox.findFirst({
    where: {
      inbox: {
        bindingId: principal.bindingId,
        kind: "TURN",
        sequence: { gt: source.inbox.sequence },
      },
      state: { in: ["SENT", "DELIVERED", "READ"] },
    },
    select: { id: true },
  })
  return {
    current,
    messageId: source.messageId,
    fresh:
      !newer &&
      !!source.sentAt &&
      source.sentAt.getTime() >
        now.getTime() - WHATSAPP_REPLY_CHOICE_LIFETIME_MS &&
      source.expiresAt > now,
  }
}

export type WhatsAppQuestionChoice =
  | { status: "none" }
  | { status: "expired" }
  | {
      status: "chosen"
      text: string
      title: string
      cancel: boolean
      draft?: { proposalId: string; revision: number }
    }

/**
 * A tap on a step question's button or list row. `none` when the tapped
 * message asked no step question (the answer choices below handle it);
 * `expired` when it was replaced, is older than ten minutes, or its draft
 * or receipt question has moved on. Never a confirmation of a review.
 */
export async function resolveAssistantWhatsAppQuestionChoice(
  db: DbClient,
  principal: WhatsAppConversationPrincipal,
  raw: WhatsAppReplyChoiceCommand,
  now = new Date(),
): Promise<WhatsAppQuestionChoice> {
  const parsed = whatsAppReplyChoiceCommandSchema.safeParse(raw)
  if (!parsed.success) return { status: "none" }
  const source = await sentReplySource(db, principal, parsed.data, now)
  if (!source) return { status: "none" }
  const scope = {
    messageId: source.messageId,
    conversationId: source.current.conversation.id,
    userId: source.current.scope.userId,
  }
  const question = await committedQuestion(db, scope)
  if (!question) return { status: "none" }
  const choice = question.choices[parsed.data.index - 1]
  if (
    !choice ||
    !source.fresh ||
    !(await channelQuestionCurrent(db, question, scope, now))
  )
    return { status: "expired" }
  return {
    status: "chosen",
    text: choice.text,
    title: choice.title,
    cancel: choice.cancel === true,
    ...(question.draft
      ? {
          draft: {
            proposalId: question.draft.proposalId,
            revision: question.draft.revision,
          },
        }
      : {}),
  }
}

/** Returns only an existing saved plain reply; never a principal, tool call or confirmation. */
export async function resolveAssistantWhatsAppReplyChoice(
  db: DbClient,
  principal: WhatsAppConversationPrincipal,
  raw: WhatsAppReplyChoiceCommand,
  now = new Date(),
) {
  const parsed = whatsAppReplyChoiceCommandSchema.safeParse(raw)
  if (!parsed.success) return
  const current = await resolveAssistantWhatsAppConversation(db, principal, now)
  if (current.conversation.purpose !== "GENERAL") return
  const digest = await assistantWhatsAppAuthorityDigest(db, current)
  const command = parsed.data
  const source = await db.assistantWhatsAppOutbox.findFirst({
    where: {
      ...(command.sourceOutboxId ? { id: command.sourceOutboxId } : {}),
      phoneNumberId: principal.phoneNumberId,
      providerMessageId: command.replyToMessageId,
      state: { in: ["SENT", "DELIVERED", "READ"] },
      renderKind: "reply",
      authorityDigest: digest,
      sentAt: {
        gt: new Date(now.getTime() - WHATSAPP_REPLY_CHOICE_LIFETIME_MS),
      },
      expiresAt: { gt: now },
      inbox: {
        bindingId: principal.bindingId,
        kind: "TURN",
        state: "COMPLETED",
      },
      deliveryAttempts: {
        some: {
          state: "ACCEPTED",
          providerMessageId: command.replyToMessageId,
        },
      },
    },
    include: { inbox: { select: { sequence: true } } },
  })
  if (!source?.messageId || source.chunkIndex !== source.chunkCount - 1) return
  const newer = await db.assistantWhatsAppOutbox.findFirst({
    where: {
      inbox: {
        bindingId: principal.bindingId,
        kind: "TURN",
        sequence: { gt: source.inbox.sequence },
      },
      state: { in: ["SENT", "DELIVERED", "READ"] },
    },
    select: { id: true },
  })
  if (newer) return
  const choices = await committedChoices(db, {
    messageId: source.messageId,
    userId: current.scope.userId,
    conversationId: current.conversation.id,
  })
  return choices?.[command.index - 1]?.text
}

/**
 * A Setup/Product suggestion tap returns the exact saved `Review drafts` command of
 * that sent message. The source is re-rendered from current canonical state and must
 * match the sent chunk exactly, so any draft change since then expires the choice.
 */
export async function resolveAssistantWhatsAppWorkflowReplyChoice(
  db: DbClient,
  principal: WhatsAppConversationPrincipal,
  raw: WhatsAppReplyChoiceCommand,
  now = new Date(),
) {
  const parsed = whatsAppReplyChoiceCommandSchema.safeParse(raw)
  if (!parsed.success) return
  const current = await resolveAssistantWhatsAppConversation(db, principal, now)
  const purpose = current.conversation.purpose
  if (
    (purpose !== "SETUP" && purpose !== "PRODUCT_CREATE") ||
    !whatsAppWorkflowEnabled(purpose)
  )
    return
  const digest = await assistantWhatsAppAuthorityDigest(db, current)
  const command = parsed.data
  const source = await db.assistantWhatsAppOutbox.findFirst({
    where: {
      ...(command.sourceOutboxId ? { id: command.sourceOutboxId } : {}),
      phoneNumberId: principal.phoneNumberId,
      providerMessageId: command.replyToMessageId,
      state: { in: ["SENT", "DELIVERED", "READ"] },
      renderKind: "reply",
      rendererVersion: WHATSAPP_WORKFLOW_RENDER_VERSION,
      authorityDigest: digest,
      sentAt: {
        gt: new Date(now.getTime() - WHATSAPP_REPLY_CHOICE_LIFETIME_MS),
      },
      expiresAt: { gt: now },
      inbox: {
        bindingId: principal.bindingId,
        kind: "TURN",
        state: "COMPLETED",
      },
      deliveryAttempts: {
        some: {
          state: "ACCEPTED",
          providerMessageId: command.replyToMessageId,
        },
      },
    },
    include: { inbox: { select: { id: true, sequence: true } } },
  })
  if (!source?.messageId || source.chunkIndex !== source.chunkCount - 1) return
  const newer = await db.assistantWhatsAppOutbox.findFirst({
    where: {
      inbox: {
        bindingId: principal.bindingId,
        kind: "TURN",
        sequence: { gt: source.inbox.sequence },
      },
      state: { in: ["SENT", "DELIVERED", "READ"] },
    },
    select: { id: true },
  })
  if (newer) return
  const run = await db.assistantRun.findFirst({
    where: {
      assistantMessageId: source.messageId,
      conversationId: current.conversation.id,
      actorUserId: current.scope.userId,
      status: "COMPLETED",
    },
    select: { id: true },
  })
  if (!run) return
  const rendered = await renderAssistantWhatsAppWorkflowReply(db, {
    inboxId: source.inbox.id,
    runId: run.id,
    actorUserId: current.scope.userId,
    tenantId: current.scope.tenantId,
    storeId: current.scope.storeId,
    purpose,
    rendererVersion: WHATSAPP_WORKFLOW_RENDER_VERSION,
    trustedAppOrigin: workflowTrustedAppOrigin(),
  })
  const last = rendered?.chunks[source.chunkIndex]
  if (
    !rendered ||
    rendered.kind !== "reply" ||
    rendered.chunks.length !== source.chunkCount ||
    last === undefined ||
    createHash("sha256").update(last).digest("hex") !== source.contentDigest
  )
    return
  return rendered.choices?.[command.index - 1]?.text
}
