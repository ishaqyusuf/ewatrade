import type { WhatsAppTurnResult } from "@ewatrade/assistant/channels/worker"
import {
  assistantWhatsAppPilotUserIds,
  readAssistantWhatsAppConfig,
} from "@ewatrade/communications"
import { prisma } from "@ewatrade/db"
import {
  AssistantWhatsAppError,
  claimAssistantWhatsAppInbox,
  nextAssistantWhatsAppInbox,
  processAssistantWhatsAppControl,
  recoverAssistantWhatsAppInboxRun,
  retryAssistantWhatsAppInbox,
  settleAssistantWhatsAppInbox,
  settleAssistantWhatsAppNotice,
  waitForAssistantWhatsAppTextBurst,
} from "@ewatrade/db/assistant-whatsapp"
import { TRPCError } from "@trpc/server"
import { z } from "zod"
import { processAssistantWhatsAppAction } from "./channel-action-turn"
import { dispatchAssistantWhatsAppReply } from "./channel-delivery"
import { sendAssistantWhatsAppDisconnectNotice } from "./channel-disconnect-notice"
import { cancelAssistantWhatsAppCurrentDraft } from "./channel-draft-controls"
import { processAssistantWhatsAppFlowTurn } from "./channel-flow-turn"
import {
  assistantWhatsAppHelpExamples,
  assistantWhatsAppMenuCapabilities,
} from "./channel-help"
import { prepareAssistantWhatsAppMediaTurn } from "./channel-media-turn"
import { processAssistantWhatsAppOrderReviewPageTurn } from "./channel-order-review-page-turn"
import { createLinkedAssistantContext } from "./channel-principal"
import { processAssistantWhatsAppEditRequest } from "./channel-proposal-edit"
import { processAssistantWhatsAppReadPageTurn } from "./channel-read-page-turn"
import { processAssistantWhatsAppReplyChoiceTurn } from "./channel-reply-choice-turn"
import { prepareAssistantWhatsAppReview } from "./channel-review-staging"
import { startAssistantWhatsAppTyping } from "./channel-typing"
import { prepareAssistantWhatsAppWebReview } from "./channel-web-review-staging"
import {
  createAssistantWhatsAppWorkflowReceiptContext,
  processAssistantWhatsAppWorkflowAction,
} from "./channel-workflow-action-turn"
import { prepareAssistantWhatsAppWorkflowReview } from "./channel-workflow-review-staging"
import { createChannelWorkflowTurn } from "./channel-workflow-turn"
import type { GeneralContext } from "./general-context"
import { createGeneralAssistantTurn } from "./general-turn"
import { GeneralTurnError } from "./general-turn-contract"
import type { GeneralTurnInput } from "./general-turn-contract"
import { WorkflowTurnError } from "./workflow-turn-contract"

const textContent = z
  .object({
    type: z.literal("text"),
    text: z.string().min(1).max(8000),
    replyToMessageId: z.string().optional(),
    burst: z
      .object({
        originalText: z.string().min(1).max(8000),
        sourceIds: z.array(z.string().min(1).max(128)).min(1).max(4),
      })
      .strict()
      .optional(),
  })
  .strict()
export function defaultChannelTurnDependencies() {
  return {
    enabled: () => Boolean(readAssistantWhatsAppConfig()),
    control: async (id: string) => {
      const result = await processAssistantWhatsAppControl(
        prisma,
        id,
        assistantWhatsAppPilotUserIds(),
        new Date(),
        {
          helpExamples: assistantWhatsAppHelpExamples,
          menuCapabilities: assistantWhatsAppMenuCapabilities,
          cancelDraft: cancelAssistantWhatsAppCurrentDraft,
        },
      )
      const receipt = result?.disconnectedControlId
      if (receipt)
        try {
          await sendAssistantWhatsAppDisconnectNotice(receipt)
        } catch {
          console.error("[assistant] disconnect receipt outcome unavailable")
        }
      return result
    },
    claim: async (id: string) => {
      await waitForAssistantWhatsAppTextBurst(prisma, id)
      return claimAssistantWhatsAppInbox(
        prisma,
        id,
        assistantWhatsAppPilotUserIds(),
      )
    },
    recover: (lease: Parameters<typeof recoverAssistantWhatsAppInboxRun>[1]) =>
      recoverAssistantWhatsAppInboxRun(prisma, lease),
    context: (
      principal: Parameters<typeof createLinkedAssistantContext>[1],
      requestId: string,
      lease: Parameters<typeof recoverAssistantWhatsAppInboxRun>[1],
    ) =>
      createLinkedAssistantContext(prisma, principal, requestId, lease).catch(
        async (error: unknown) => {
          try {
            return await createAssistantWhatsAppWorkflowReceiptContext(
              prisma,
              principal,
              lease,
            )
          } catch {
            throw error
          }
        },
      ),
    createTurn: createGeneralAssistantTurn,
    flow: processAssistantWhatsAppFlowTurn,
    readPage: async (
      ...args: Parameters<typeof processAssistantWhatsAppReadPageTurn>
    ) =>
      (await processAssistantWhatsAppOrderReviewPageTurn(...args)) ||
      processAssistantWhatsAppReadPageTurn(...args),
    replyChoice: processAssistantWhatsAppReplyChoiceTurn,
    typing: startAssistantWhatsAppTyping,
    createWorkflowTurn: createChannelWorkflowTurn,
    prepareMedia: prepareAssistantWhatsAppMediaTurn,
    notice: (
      principal: Parameters<typeof createLinkedAssistantContext>[1],
      lease: Parameters<typeof settleAssistantWhatsAppInbox>[1],
      code: Parameters<typeof settleAssistantWhatsAppNotice>[1]["code"],
    ) => settleAssistantWhatsAppNotice(prisma, { principal, lease, code }),
    action: async (
      ctx: Parameters<typeof processAssistantWhatsAppAction>[0],
      lease: Parameters<typeof processAssistantWhatsAppAction>[1],
    ) =>
      (await processAssistantWhatsAppEditRequest(ctx, lease)) ??
      processAssistantWhatsAppAction(ctx, lease),
    workflowAction: processAssistantWhatsAppWorkflowAction,
    settle: (
      lease: Parameters<typeof settleAssistantWhatsAppInbox>[1],
      errorCode?: string,
    ) =>
      (async () => {
        const review = errorCode
          ? undefined
          : await prepareAssistantWhatsAppReview(prisma, lease).catch(
              () => undefined,
            )
        const webReview =
          errorCode || review
            ? undefined
            : await prepareAssistantWhatsAppWebReview(prisma, lease).catch(
                () => undefined,
              )
        const workflowReview = errorCode
          ? undefined
          : await prepareAssistantWhatsAppWorkflowReview(prisma, lease).catch(
              () => undefined,
            )
        return settleAssistantWhatsAppInbox(prisma, lease, {
          permittedUserIds: readAssistantWhatsAppConfig()
            ? assistantWhatsAppPilotUserIds()
            : [],
          errorCode,
          review,
          webReview,
          workflowReview,
        })
      })(),
    retry: (lease: Parameters<typeof retryAssistantWhatsAppInbox>[1]) =>
      retryAssistantWhatsAppInbox(prisma, lease),
    next: (
      bindingId: string,
    ): Promise<Awaited<ReturnType<typeof nextAssistantWhatsAppInbox>>> =>
      nextAssistantWhatsAppInbox(prisma, bindingId),
    /** A failed turn's fixed outage notice; the route only dispatches completed turns. */
    dispatchNotice: dispatchAssistantWhatsAppReply,
  }
}
export type ChannelTurnDependencies = Omit<
  ReturnType<typeof defaultChannelTurnDependencies>,
  | "control"
  | "action"
  | "workflowAction"
  | "createWorkflowTurn"
  | "notice"
  | "prepareMedia"
  | "flow"
  | "readPage"
  | "replyChoice"
  | "typing"
  | "dispatchNotice"
> & {
  dispatchNotice?: (ingressId: string) => Promise<unknown>
  typing?: (
    ctx: Parameters<typeof startAssistantWhatsAppTyping>[0],
    inbox: Parameters<typeof startAssistantWhatsAppTyping>[1],
  ) => Promise<unknown>
  control?: ReturnType<typeof defaultChannelTurnDependencies>["control"]
  action?: ReturnType<typeof defaultChannelTurnDependencies>["action"]
  workflowAction?: ReturnType<
    typeof defaultChannelTurnDependencies
  >["workflowAction"]
  createWorkflowTurn?: ReturnType<
    typeof defaultChannelTurnDependencies
  >["createWorkflowTurn"]
  notice?: ReturnType<typeof defaultChannelTurnDependencies>["notice"]
  prepareMedia?: ReturnType<
    typeof defaultChannelTurnDependencies
  >["prepareMedia"]
  flow?: ReturnType<typeof defaultChannelTurnDependencies>["flow"]
  readPage?: ReturnType<typeof defaultChannelTurnDependencies>["readPage"]
  replyChoice?: ReturnType<typeof defaultChannelTurnDependencies>["replyChoice"]
}

/** Internal worker operation. Service auth never substitutes for current linked merchant authority. */
export async function processAssistantChannelTurn(
  ingressId: string,
  deps: ChannelTurnDependencies = defaultChannelTurnDependencies(),
): Promise<WhatsAppTurnResult> {
  if (!deps.enabled()) return { status: "disabled" }
  const control = await deps.control?.(ingressId)
  if (control) return control
  const claim = await deps.claim(ingressId)
  const dispatchNotice = async (id: string) => {
    try {
      await deps.dispatchNotice?.(id)
    } catch {
      console.error("[assistant] notice dispatch deferred to recovery")
    }
  }
  const next = async () => {
    const bindingId =
      claim.kind === "claimed" ? claim.lease.bindingId : claim.bindingId
    const row = bindingId ? await deps.next(bindingId) : null
    return row && row.id !== ingressId ? { nextIngressId: row.id } : {}
  }
  if (claim.kind !== "claimed") {
    if ("notice" in claim && claim.notice) await dispatchNotice(ingressId)
    return {
      status: claim.kind,
      ...(claim.kind === "busy" ? {} : await next()),
    }
  }
  const finish = async (errorCode?: string): Promise<WhatsAppTurnResult> => {
    const settled = await deps.settle(claim.lease, errorCode)
    if (settled && "notice" in settled && settled.notice)
      await dispatchNotice(claim.lease.inboxId)
    return {
      status: !settled
        ? "busy"
        : settled.state === "COMPLETED"
          ? "completed"
          : settled.state === "CANCELLED"
            ? "cancelled"
            : "failed",
      ...(settled ? await next() : {}),
    }
  }
  if (claim.inbox.kind === "ACTION") {
    if (claim.purpose === "GENERAL" ? !deps.action : !deps.workflowAction) {
      await deps.retry(claim.lease)
      return { status: "retry" }
    }
    try {
      const ctx = await deps.context(
        claim.principal,
        claim.inbox.requestId,
        claim.lease,
      )
      const result =
        claim.purpose !== "GENERAL" && deps.workflowAction
          ? await deps.workflowAction(ctx, claim.lease)
          : deps.action
            ? await deps.action(ctx as GeneralContext, claim.lease)
            : undefined
      if (!result) throw Error("Channel action unavailable")
      return { status: result.status, ...(await next()) }
    } catch {
      // The action transaction rolled back or outcome is unresolved; only its
      // own durable proof/result can recover. Never start a model turn here.
      await deps.retry(claim.lease)
      return { status: "retry" }
    }
  }
  // Reloading the exact actor/request/conversation recovers a crash after canonical commit.
  const prior = await deps.recover(claim.lease)
  if (prior) {
    if (prior.status === "RUNNING") return { status: "busy" }
    return finish(
      prior.status === "COMPLETED" && prior.assistantMessageId
        ? undefined
        : (prior.errorCode ?? "TURN_FAILED"),
    )
  }
  try {
    const ctx = await deps.context(
      claim.principal,
      claim.inbox.requestId,
      claim.lease,
    )
    const replyChoice = await deps.replyChoice?.(
      ctx as GeneralContext,
      claim.lease,
      claim.inbox,
    )
    if (replyChoice?.kind === "completed") return finish()
    const inputInbox =
      replyChoice?.kind === "input"
        ? { ...claim.inbox, content: { type: "text", text: replyChoice.text } }
        : claim.inbox
    const parsed = textContent.safeParse(inputInbox.content)
    if (
      deps.readPage &&
      (await deps.readPage(ctx as GeneralContext, claim.lease, claim.inbox))
    )
      return finish()
    if (
      deps.flow &&
      (await deps.flow(ctx as GeneralContext, claim.lease, inputInbox))
    )
      return finish()
    let parts: GeneralTurnInput["message"]["parts"] = parsed.success
      ? [{ type: "text", text: parsed.data.text }]
      : []
    if (!parts.length && !parsed.success && deps.prepareMedia) {
      const prepared = await deps.prepareMedia(
        ctx as GeneralContext,
        claim.lease,
        claim.inbox,
      )
      if (prepared.kind === "completed")
        return { status: "completed", ...(await next()) }
      if (prepared.kind === "retry") return { status: "retry" }
      if (prepared.kind === "input") parts = prepared.parts
    }
    if (!parts.length) return finish("BAD_REQUEST")
    const input = {
      conversationId: claim.conversationId,
      requestId: claim.inbox.requestId,
      // A step question's tap applies only to the draft revision it asked about.
      ...(replyChoice?.kind === "input" && replyChoice.choice
        ? { saleChoice: replyChoice.choice }
        : {}),
      message: {
        id: claim.inbox.userMessageId,
        role: "user" as const,
        parts,
      },
    }
    if (
      claim.purpose === "GENERAL" &&
      "session" in ctx &&
      "tenantContext" in ctx
    )
      await deps.typing?.(ctx, claim.inbox).catch(() => {})
    const turn =
      claim.purpose === "GENERAL"
        ? await deps.createTurn(ctx as GeneralContext, input)
        : deps.createWorkflowTurn
          ? await deps.createWorkflowTurn(ctx as GeneralContext, input)
          : undefined
    if (!turn) return finish("WORKFLOW_NOT_READY")
    // Drain locally. No SSE delta/tool output/private text crosses the job HTTP boundary.
    const reader = turn.stream.getReader()
    try {
      while (!(await reader.read()).done) {
        /* Finalize canonical state before returning. */
      }
    } finally {
      reader.releaseLock()
    }
    const result = await turn.completion
    return await finish(
      result.status === "COMPLETED" &&
        result.persisted &&
        result.assistantMessageId
        ? undefined
        : (result.errorCode ?? "FINALIZATION_FAILED"),
    )
  } catch (error) {
    if (error instanceof WorkflowTurnError) {
      if (error.code === "WORKFLOW_NOT_READY" && deps.notice) {
        await deps.notice(claim.principal, claim.lease, "WORKFLOW_NOT_READY")
        return { status: "completed", ...(await next()) }
      }
      if (
        ["ASSISTANT_UNAVAILABLE", "REQUEST_IN_PROGRESS"].includes(error.code)
      ) {
        await deps.retry(claim.lease)
        return { status: "retry" }
      }
      return finish(error.code)
    }
    if (error instanceof AssistantWhatsAppError)
      return finish("AUTHORITY_CHANGED")
    if (
      (error instanceof GeneralTurnError &&
        error.code === "ASSISTANT_UNAVAILABLE") ||
      (error instanceof TRPCError && error.code === "CONFLICT")
    ) {
      await deps.retry(claim.lease)
      return { status: "retry" }
    }
    if (
      error instanceof GeneralTurnError &&
      error.code === "REQUEST_REPLAYED"
    ) {
      const saved = await deps.recover(claim.lease)
      if (saved?.status === "RUNNING") return { status: "busy" }
      return finish(
        saved?.status === "COMPLETED" && saved.assistantMessageId
          ? undefined
          : (saved?.errorCode ?? "TURN_FAILED"),
      )
    }
    if (
      (error instanceof GeneralTurnError &&
        ["BUDGET_EXHAUSTED", "NOT_FOUND", "BAD_REQUEST"].includes(
          error.code,
        )) ||
      (error instanceof TRPCError &&
        ["UNAUTHORIZED", "FORBIDDEN", "NOT_FOUND"].includes(error.code))
    )
      return finish(
        error instanceof GeneralTurnError ? error.code : "AUTHORITY_CHANGED",
      )
    // Unknown failures retain the lease. Recovery inspects the saved request before deciding anything.
    throw new Error("Assistant channel turn interrupted.")
  }
}
