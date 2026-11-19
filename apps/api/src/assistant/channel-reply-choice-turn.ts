import {
  CHANNEL_CHOICE_CANCELLED,
  CHANNEL_CHOICE_EXPIRED,
} from "@ewatrade/assistant/channels/draft-question"
import {
  type WhatsAppReplyChoiceCommand,
  whatsAppReplyChoiceContentSchema,
} from "@ewatrade/assistant/channels/reply-choices"
import {
  beginAssistantRunInTransaction,
  completeAssistantRunInTransaction,
} from "@ewatrade/db/assistant"
import { readGeneralActiveRun } from "@ewatrade/db/assistant-general"
import {
  type WhatsAppInboxLease,
  type WhatsAppQuestionChoice,
  resolveAssistantWhatsAppQuestionChoice,
  resolveAssistantWhatsAppReplyChoice,
  resolveAssistantWhatsAppWorkflowReplyChoice,
  stampAssistantWhatsAppExecution,
} from "@ewatrade/db/assistant-whatsapp"
import { TRPCError } from "@trpc/server"
import {
  isLinkedWhatsAppIdentity,
  lockLinkedAssistantIdentity,
} from "./channel-principal"
import { inFreshLinkedWorkflowTransaction } from "./channel-workflow-turn"
import type { GeneralContext } from "./general-context"
import {
  decideGeneralProposalInTransaction,
  inFreshGeneralTransaction,
} from "./general-proposals"
import { processAssistantWhatsAppReviewLinkRecoveryTurn } from "./review-links"
import { requireSetupAssistantScope } from "./setup-context"

type Inbox = { requestId: string; userMessageId: string; content: unknown }
export type WhatsAppReplyChoiceTurnResult =
  | { kind: "none" }
  | {
      kind: "input"
      text: string
      /** A step question's choice, applied only to this exact draft revision. */
      choice?: { proposalId: string; revision: number; text: string }
    }
  | { kind: "completed" }
const MODEL = {
  provider: "deterministic",
  model: "whatsapp-reply-choice-v1",
  promptVersion: "whatsapp-reply-choice-v1",
}
const recovery =
  "That option expired, was replaced, or your access changed. Ask the question again, or type your answer here. Nothing was changed."
export const WHATSAPP_WORKFLOW_CHOICE_EXPIRED =
  "That choice expired. Nothing was changed."
const workflowPurposes = new Set(["SETUP", "PRODUCT_CREATE"])

/**
 * A Setup/Product "Review N drafts" tap becomes exactly its saved typed command
 * (`Review drafts k1, k2, k3`). It never confirms, never picks drafts by itself.
 */
async function processWorkflowReplyChoice(
  ctx: GeneralContext,
  inbox: Inbox,
  command:
    | Parameters<typeof resolveAssistantWhatsAppWorkflowReplyChoice>[2]
    | undefined,
): Promise<WhatsAppReplyChoiceTurnResult> {
  if (!isLinkedWhatsAppIdentity(ctx.session))
    throw new TRPCError({ code: "UNAUTHORIZED" })
  const principal = ctx.session.principal
  const saved = command
    ? await resolveAssistantWhatsAppWorkflowReplyChoice(
        ctx.db,
        principal,
        command,
      )
    : undefined
  return inFreshLinkedWorkflowTransaction<WhatsAppReplyChoiceTurnResult>(
    ctx,
    async (fresh) => {
      if (!isLinkedWhatsAppIdentity(fresh.session))
        throw new TRPCError({ code: "UNAUTHORIZED" })
      // Re-resolve the exact sent source, binding, authority and drafts after locking.
      const latest = command
        ? await resolveAssistantWhatsAppWorkflowReplyChoice(
            fresh.db,
            fresh.session.principal,
            command,
          )
        : undefined
      if (saved && latest === saved) return { kind: "input", text: latest }
      const conversationId = fresh.assistantConversationId
      if (!conversationId) throw new TRPCError({ code: "UNAUTHORIZED" })
      const scope = requireSetupAssistantScope(fresh)
      if (
        await fresh.db.assistantRun.count({
          where: { conversationId, status: "RUNNING" },
        })
      )
        throw new TRPCError({
          code: "CONFLICT",
          message: "A reply is running.",
        })
      const actorUserId = scope.userId
      const begun = await beginAssistantRunInTransaction(fresh.db, {
        ...MODEL,
        actorUserId,
        conversationId,
        requestId: inbox.requestId,
        userMessage: {
          id: inbox.userMessageId,
          role: "user",
          parts: [
            {
              type: "text",
              text: "A WhatsApp reply option could not be accepted.",
            },
          ],
        },
      })
      if (!begun.replay)
        await completeAssistantRunInTransaction(fresh.db, {
          ...MODEL,
          runId: begun.run.id,
          tenantId: scope.tenantId,
          actorUserId,
          status: "COMPLETED",
          assistantMessage: {
            id: `${inbox.requestId}-reply-choice-answer`,
            role: "assistant",
            parts: [{ type: "text", text: WHATSAPP_WORKFLOW_CHOICE_EXPIRED }],
          },
        })
      return { kind: "completed" }
    },
  )
}

/** A saved clarification reply becomes untrusted user text, never approval or tool authority. */
export async function processAssistantWhatsAppReplyChoiceTurn(
  ctx: GeneralContext,
  lease: WhatsAppInboxLease,
  inbox: Inbox,
): Promise<WhatsAppReplyChoiceTurnResult> {
  // Fixed review-link replies (New link, Cancel draft, Check status) answer first.
  const recovery = await processAssistantWhatsAppReviewLinkRecoveryTurn(
    ctx,
    lease,
    inbox,
  )
  if (recovery) return recovery
  const parsed = whatsAppReplyChoiceContentSchema.safeParse(inbox.content)
  const invalid = Boolean(
    inbox.content &&
      typeof inbox.content === "object" &&
      "type" in inbox.content &&
      ["reply_choice", "invalid_reply_choice"].includes(
        String(inbox.content.type),
      ),
  )
  if (!parsed.success && !invalid) return { kind: "none" }
  if (
    isLinkedWhatsAppIdentity(ctx.session) &&
    workflowPurposes.has(ctx.session.purpose)
  )
    return processWorkflowReplyChoice(
      ctx,
      inbox,
      parsed.success ? parsed.data.command : undefined,
    )
  if (
    !isLinkedWhatsAppIdentity(ctx.session) ||
    ctx.session.purpose !== "GENERAL"
  )
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Choose the current business assistant chat.",
    })
  // A step question's button or list row (family 21), bound to its draft revision.
  const asked = parsed.success
    ? await resolveAssistantWhatsAppQuestionChoice(
        ctx.db,
        ctx.session.principal,
        parsed.data.command,
      )
    : ({ status: "none" } as const)
  if (parsed.success && asked.status !== "none")
    return processQuestionChoice(ctx, lease, inbox, parsed.data.command, asked)
  const saved = parsed.success
    ? await resolveAssistantWhatsAppReplyChoice(
        ctx.db,
        ctx.session.principal,
        parsed.data.command,
      )
    : undefined
  return inFreshGeneralTransaction<WhatsAppReplyChoiceTurnResult>(
    ctx,
    async (fresh) => {
      if (
        !isLinkedWhatsAppIdentity(fresh.session) ||
        fresh.session.purpose !== "GENERAL"
      )
        throw new TRPCError({ code: "UNAUTHORIZED" })
      const current = await lockLinkedAssistantIdentity(fresh.db, fresh.session)
      await stampAssistantWhatsAppExecution(fresh.db, lease, current)
      // Re-resolve exact sent source, current binding, authority and expiry after locking.
      const latest = parsed.success
        ? await resolveAssistantWhatsAppReplyChoice(
            fresh.db,
            fresh.session.principal,
            parsed.data.command,
          )
        : undefined
      if (saved && latest === saved) return { kind: "input", text: latest }
      await fresh.db
        .$queryRaw`SELECT id FROM "AssistantConversation" WHERE id=${current.conversation.id} FOR UPDATE`
      const active = await readGeneralActiveRun(
        fresh.db,
        current.scope,
        current.conversation.id,
      )
      if (active)
        throw new TRPCError({
          code: "CONFLICT",
          message: "A reply is running.",
        })
      const begun = await beginAssistantRunInTransaction(fresh.db, {
        ...MODEL,
        actorUserId: current.scope.userId,
        conversationId: current.conversation.id,
        requestId: inbox.requestId,
        userMessage: {
          id: inbox.userMessageId,
          role: "user",
          parts: [
            {
              type: "text",
              text: "A WhatsApp reply option could not be accepted.",
            },
          ],
        },
      })
      if (!begun.replay)
        await completeAssistantRunInTransaction(fresh.db, {
          ...MODEL,
          runId: begun.run.id,
          tenantId: current.scope.tenantId,
          actorUserId: current.scope.userId,
          status: "COMPLETED",
          assistantMessage: {
            id: `${inbox.requestId}-reply-choice-answer`,
            role: "assistant",
            parts: [{ type: "text", text: recovery }],
          },
        })
      return { kind: "completed" }
    },
  )
}

/**
 * A step question's tap: the choice's saved words become the user's next
 * message for exactly that draft revision. "Cancel" cancels that revision
 * itself (typed Cancel never decides a draft in chat); a tap after the draft
 * changed, a newer message or ten minutes says the choice expired.
 */
async function processQuestionChoice(
  ctx: GeneralContext,
  lease: WhatsAppInboxLease,
  inbox: Inbox,
  command: WhatsAppReplyChoiceCommand,
  asked: Exclude<WhatsAppQuestionChoice, { status: "none" }>,
): Promise<WhatsAppReplyChoiceTurnResult> {
  return inFreshGeneralTransaction<WhatsAppReplyChoiceTurnResult>(
    ctx,
    async (fresh) => {
      if (
        !isLinkedWhatsAppIdentity(fresh.session) ||
        fresh.session.purpose !== "GENERAL"
      )
        throw new TRPCError({ code: "UNAUTHORIZED" })
      const current = await lockLinkedAssistantIdentity(fresh.db, fresh.session)
      // Re-resolve the exact sent question, its draft revision and authority after locking.
      const latest = await resolveAssistantWhatsAppQuestionChoice(
        fresh.db,
        fresh.session.principal,
        command,
      )
      const chosen =
        asked.status === "chosen" &&
        latest.status === "chosen" &&
        latest.text === asked.text &&
        latest.draft?.proposalId === asked.draft?.proposalId &&
        latest.draft?.revision === asked.draft?.revision
          ? latest
          : undefined
      if (chosen && !chosen.cancel) {
        await stampAssistantWhatsAppExecution(fresh.db, lease, current)
        return {
          kind: "input",
          // The user's message reads as the tapped label; the handler gets the exact words.
          text: chosen.draft ? chosen.title : chosen.text,
          ...(chosen.draft
            ? { choice: { ...chosen.draft, text: chosen.text } }
            : {}),
        }
      }
      await stampAssistantWhatsAppExecution(fresh.db, lease, current)
      await fresh.db
        .$queryRaw`SELECT id FROM "AssistantConversation" WHERE id=${current.conversation.id} FOR UPDATE`
      if (
        await readGeneralActiveRun(
          fresh.db,
          current.scope,
          current.conversation.id,
        )
      )
        throw new TRPCError({
          code: "CONFLICT",
          message: "A reply is running.",
        })
      let reply = CHANNEL_CHOICE_EXPIRED
      if (chosen?.cancel && chosen.draft) {
        const cancelled = await decideGeneralProposalInTransaction(fresh, {
          proposalId: chosen.draft.proposalId,
          revision: chosen.draft.revision,
          decision: "cancel",
        })
        if (cancelled.status === "CANCELLED") reply = CHANNEL_CHOICE_CANCELLED
      }
      const begun = await beginAssistantRunInTransaction(fresh.db, {
        ...MODEL,
        actorUserId: current.scope.userId,
        conversationId: current.conversation.id,
        requestId: inbox.requestId,
        userMessage: {
          id: inbox.userMessageId,
          role: "user",
          parts: [
            {
              type: "text",
              text: chosen?.cancel ? chosen.title : "A WhatsApp reply option.",
            },
          ],
        },
      })
      if (!begun.replay)
        await completeAssistantRunInTransaction(fresh.db, {
          ...MODEL,
          runId: begun.run.id,
          tenantId: current.scope.tenantId,
          actorUserId: current.scope.userId,
          status: "COMPLETED",
          assistantMessage: {
            id: `${inbox.requestId}-reply-choice-answer`,
            role: "assistant",
            parts: [{ type: "text", text: reply }],
          },
        })
      return { kind: "completed" }
    },
  )
}
