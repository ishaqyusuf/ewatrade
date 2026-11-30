import { prepareProductPayload } from "@ewatrade/assistant/product/preparation"
import { summarizeSetupAreas } from "@ewatrade/assistant/setup/areas"
import { SETUP_ATTACHMENT_EXPIRED } from "@ewatrade/assistant/setup/attachments"
import {
  type SetupOpenQuestion,
  deriveSetupEntityState,
  sanitizeVocabulary,
  setupEntityKind,
  setupEntityPayloadSchema,
  setupOpenQuestionSchema,
} from "@ewatrade/assistant/setup/contracts"
import { summarizeSetupFollowUp } from "@ewatrade/assistant/setup/follow-up"
import { setupCommitSummaryMessage } from "@ewatrade/assistant/setup/messages"
import {
  AssistantRecordError,
  appendAssistantMessage,
  appendAssistantMessageIfLatest,
  createSetupConversation,
  findSetupConversation,
  listAssistantMessages,
  newAssistantMessageId,
  readAssistantConversation,
  readLastAssistantMessage,
  readSetupDraft,
  removeSetupDraftEntities,
  setAssistantConversationStatus,
  setSetupDraftEntityStates,
  upsertSetupDraftEntities,
} from "@ewatrade/db/assistant"
import { listSentAssistantAttachments } from "@ewatrade/db/assistant-attachments"
import type { AssistantSignal } from "@ewatrade/events/assistant-signals"
import { recordDashboardOutcome } from "@ewatrade/jobs/product-analytics"
import { TRPCError } from "@trpc/server"
import { z } from "zod"
import { assistantAnalyticsContext } from "../../assistant/analytics"
import { withExpiredAttachments } from "../../assistant/chat-attachments"
import { assistantMediaAvailability } from "../../assistant/media-availability"
import { prepareProductCategory } from "../../assistant/product-category"
import {
  commitSetupDraft,
  describeCommitError,
  isOpeningBalancePending,
} from "../../assistant/setup-commit"
import { requireSetupAssistantScope } from "../../assistant/setup-context"
import {
  SETUP_VISIT_GAP_MS,
  composeSetupOpening,
  composeSetupWelcome,
} from "../../assistant/setup-opening"
import { readSetupPrerequisites } from "../../assistant/setup-prerequisites"
import { createTRPCRouter, protectedProcedure } from "../init"
import { setupAssistantAttachmentsRouter } from "./setup-assistant-attachments"

const keysSchema = z.array(z.string().min(1).max(140)).min(1).max(200)
const conversationIdSchema = z.string().min(1).max(64)

/**
 * The setup belongs to the active Store. Writes name the conversation the owner
 * is looking at, so a Store switch in another tab (or a revoked role, checked by
 * the scope) refuses instead of acting on a different Store's setup list.
 */
export function assertSetupConversationCurrent(
  conversation: { id: string } | null | undefined,
  expectedConversationId: string,
) {
  if (conversation && conversation.id !== expectedConversationId)
    throw new TRPCError({
      code: "CONFLICT",
      message:
        "Your active store changed. Switch back to the store you were setting up, or open this store's setup list.",
    })
}

async function requireDraft(
  db: Parameters<typeof findSetupConversation>[0],
  scope: Parameters<typeof findSetupConversation>[1],
  expectedConversationId?: string,
) {
  const conversation = await findSetupConversation(db, scope)
  if (expectedConversationId)
    assertSetupConversationCurrent(conversation, expectedConversationId)
  if (!conversation?.setupDraft)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Start the setup assistant first.",
    })
  return { conversation, draftId: conversation.setupDraft.id }
}

type DraftEntities = Awaited<ReturnType<typeof readSetupDraft>>["entities"]

function isInternalUse(payload: unknown) {
  const parsed = setupEntityPayloadSchema.safeParse(payload)
  return (
    parsed.success &&
    parsed.data.kind === "product" &&
    parsed.data.usage === "INTERNAL_USE"
  )
}

/** What the owner still has to finish, for the launchpad and follow-up copy. */
function setupFollowUpState(entities: DraftEntities) {
  const committed = entities.filter((entity) => entity.state === "COMMITTED")
  return {
    ...summarizeSetupFollowUp(entities),
    committed: committed.length,
    balancesPending: committed.filter((entity) =>
      isOpeningBalancePending(entity.errorCode),
    ).length,
  }
}

/** `quiet`: open without the server greeting; the app shows its own intro. */
const setupOpenInput = z.object({ quiet: z.boolean().optional() }).optional()

export const setupAssistantRouter = createTRPCRouter({
  attachments: setupAssistantAttachmentsRouter,

  state: protectedProcedure
    .input(
      z.object({ expectedConversationId: conversationIdSchema }).optional(),
    )
    .query(async ({ ctx, input }) => {
      const role = ctx.tenantContext.membership.role
      if (!["OWNER", "ADMIN"].includes(role) || !ctx.tenantContext.activeStore)
        return { enabled: false as const }
      const scope = requireSetupAssistantScope(ctx)
      const media = assistantMediaAvailability(scope.dataClassification)
      const location = await ctx.db.store.findFirst({
        where: { id: scope.storeId, tenantId: scope.tenantId },
        select: {
          countryCode: true,
          tenant: { select: { countryCode: true } },
        },
      })
      const countryCode =
        location?.countryCode ?? location?.tenant.countryCode ?? "NG"
      const conversation = input
        ? await readAssistantConversation(
            ctx.db,
            scope,
            input.expectedConversationId,
          ).catch((error: unknown) => {
            if (error instanceof AssistantRecordError)
              throw new TRPCError({
                code: "NOT_FOUND",
                message:
                  "This saved Setup conversation is unavailable in the selected business and Store.",
              })
            throw error
          })
        : await findSetupConversation(ctx.db, scope)
      if (
        input &&
        (!conversation ||
          conversation.purpose !== "SETUP" ||
          conversation.ownerUserId !== scope.userId ||
          conversation.status !== "ACTIVE")
      )
        throw new TRPCError({
          code: "NOT_FOUND",
          message:
            "This saved Setup conversation is unavailable in the selected business and Store. Choose its original scope and try again.",
        })
      if (input)
        assertSetupConversationCurrent(
          await findSetupConversation(ctx.db, scope),
          input.expectedConversationId,
        )
      if (!conversation?.setupDraft)
        return {
          enabled: true as const,
          conversation: null,
          messages: [],
          draft: null,
          currencyCode: ctx.tenantContext.activeStore.currencyCode,
          countryCode,
          prerequisites: { termsRequired: false, financeBookMissing: false },
          followUp: setupFollowUpState([]),
          areas: summarizeSetupAreas(null, []),
          attachments: [],
          mediaEnabled: media.files,
          media,
          businessProfileKey: ctx.tenantContext.activeStore.businessProfileKey,
        }
      const [messages, draft, sent, activeRun] = await Promise.all([
        listAssistantMessages(ctx.db, conversation.id),
        readSetupDraft(ctx.db, conversation.setupDraft.id),
        listSentAssistantAttachments(ctx.db, conversation.id),
        ctx.db.assistantRun.findFirst({
          where: {
            conversationId: conversation.id,
            actorUserId: scope.userId,
            status: "RUNNING",
          },
          orderBy: { startedAt: "desc" },
          select: { id: true },
        }),
      ])
      const attachments = sent.map(({ errorCode, ...attachment }) => ({
        ...attachment,
        expired: errorCode === SETUP_ATTACHMENT_EXPIRED,
      }))
      const expired = new Set(
        attachments
          .filter((attachment) => attachment.expired)
          .map((attachment) => attachment.id),
      )
      const prerequisites = await readSetupPrerequisites(
        ctx.db,
        {
          userId: scope.userId,
          tenantId: scope.tenantId,
          currencyCode: ctx.tenantContext.tenant.currencyCode,
        },
        draft.entities,
      )
      return {
        enabled: true as const,
        conversation: {
          id: conversation.id,
          status: conversation.status,
        },
        activeRunId: activeRun?.id ?? null,
        messages: withExpiredAttachments(
          messages.map(({ id, role, parts }) => ({ id, role, parts })),
          expired,
        ),
        draft,
        currencyCode: ctx.tenantContext.activeStore.currencyCode,
        countryCode,
        prerequisites,
        followUp: setupFollowUpState(draft.entities),
        areas: summarizeSetupAreas(draft.areas, draft.entities),
        attachments,
        mediaEnabled: media.files,
        media,
        /** Ranks library illustrations in the setup list's picker. */
        businessProfileKey: ctx.tenantContext.activeStore.businessProfileKey,
      }
    }),

  /**
   * What the Overview banner, search and links need: availability, the
   * conversation's status, follow-up counts and areas. The modal reads the
   * full `state` (messages, attachments, run, prerequisites) only when open.
   */
  summary: protectedProcedure.query(async ({ ctx }) => {
    const role = ctx.tenantContext.membership.role
    if (!["OWNER", "ADMIN"].includes(role) || !ctx.tenantContext.activeStore)
      return { enabled: false as const }
    const scope = requireSetupAssistantScope(ctx)
    const media = assistantMediaAvailability(scope.dataClassification)
    const conversation = await findSetupConversation(ctx.db, scope)
    const draft = conversation?.setupDraft
      ? await readSetupDraft(ctx.db, conversation.setupDraft.id)
      : null
    return {
      enabled: true as const,
      conversation:
        conversation && draft
          ? { id: conversation.id, status: conversation.status }
          : null,
      followUp: setupFollowUpState(draft?.entities ?? []),
      areas: summarizeSetupAreas(draft?.areas ?? null, draft?.entities ?? []),
      mediaEnabled: media.files,
    }
  }),

  start: protectedProcedure
    .input(setupOpenInput)
    .mutation(async ({ ctx, input }) => {
      const scope = requireSetupAssistantScope(ctx)
      const existing = await findSetupConversation(ctx.db, scope)
      if (existing) return { conversationId: existing.id }
      // The chat opens straight into the guided setup: no offer step. A quiet
      // open leaves the greeting to the caller (Add item's own intro).
      const opening = input?.quiet
        ? null
        : await composeSetupOpening(ctx.db, scope)
      const conversation = await createSetupConversation(
        ctx.db,
        scope,
        opening
          ? [
              {
                id: newAssistantMessageId(),
                role: "assistant",
                parts: [{ type: "text", text: opening }],
              },
            ]
          : [],
        { status: "ACTIVE" },
      )
      return { conversationId: conversation.id }
    }),

  begin: protectedProcedure
    .input(setupOpenInput)
    .mutation(async ({ ctx, input }) => {
      const scope = requireSetupAssistantScope(ctx)
      const { conversation, draftId } = await requireDraft(ctx.db, scope)
      if (conversation.status === "ACTIVE") return { status: "ACTIVE" as const }
      // Older conversations still OFFERED get the guided opening; finished or
      // skipped ones come back with a tailored welcome. A quiet open adds none.
      const text = input?.quiet
        ? null
        : conversation.status === "OFFERED"
          ? await composeSetupOpening(ctx.db, scope)
          : await composeSetupWelcome(ctx.db, scope, draftId)
      const changed = await setAssistantConversationStatus(ctx.db, {
        conversationId: conversation.id,
        from: ["OFFERED", "SKIPPED", "COMPLETED"],
        to: "ACTIVE",
        appendMessages: text
          ? [
              {
                id: newAssistantMessageId(),
                role: "assistant",
                parts: [{ type: "text", text }],
              },
            ]
          : [],
      })
      if (!changed)
        throw new TRPCError({
          code: "CONFLICT",
          message: "This setup conversation has already finished.",
        })
      return { status: "ACTIVE" as const }
    }),

  /**
   * A new visit (not a reload): after a quiet gap the chat greets the owner
   * again and mentions what is unfinished. Idempotent inside the gap.
   */
  visit: protectedProcedure
    .input(z.object({ conversationId: conversationIdSchema }))
    .mutation(async ({ ctx, input }) => {
      const scope = requireSetupAssistantScope(ctx)
      const { conversation, draftId } = await requireDraft(
        ctx.db,
        scope,
        input.conversationId,
      )
      if (conversation.status !== "ACTIVE") return { appended: false }
      const last = await readLastAssistantMessage(ctx.db, conversation.id)
      if (!last || Date.now() - last.createdAt.getTime() < SETUP_VISIT_GAP_MS)
        return { appended: false }
      const text = await composeSetupWelcome(ctx.db, scope, draftId)
      // Another tab or a double mount may have greeted while this one was
      // written: append only if nothing new arrived, under a row lock.
      const appended = await appendAssistantMessageIfLatest(ctx.db, {
        conversationId: conversation.id,
        expectedLastMessageId: last.id,
        message: {
          id: newAssistantMessageId(),
          role: "assistant",
          parts: [{ type: "text", text }],
        },
      })
      return { appended }
    }),

  skip: protectedProcedure
    .input(z.object({ conversationId: conversationIdSchema }).optional())
    .mutation(async ({ ctx, input }) => {
      const scope = requireSetupAssistantScope(ctx)
      const { conversation } = await requireDraft(
        ctx.db,
        scope,
        input?.conversationId,
      )
      await setAssistantConversationStatus(ctx.db, {
        conversationId: conversation.id,
        from: ["OFFERED", "ACTIVE"],
        to: "SKIPPED",
      })
      return { status: "SKIPPED" as const }
    }),

  /** "Done for now" after records were added; the launchpad offers to continue. */
  finish: protectedProcedure
    .input(z.object({ conversationId: conversationIdSchema }).optional())
    .mutation(async ({ ctx, input }) => {
      const scope = requireSetupAssistantScope(ctx)
      const { conversation } = await requireDraft(
        ctx.db,
        scope,
        input?.conversationId,
      )
      await setAssistantConversationStatus(ctx.db, {
        conversationId: conversation.id,
        from: ["ACTIVE"],
        to: "COMPLETED",
      })
      return { status: "COMPLETED" as const }
    }),

  updateEntity: protectedProcedure
    .input(
      z.object({
        conversationId: conversationIdSchema,
        key: z.string().min(1).max(140),
        payload: setupEntityPayloadSchema,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const scope = requireSetupAssistantScope(ctx)
      const { draftId } = await requireDraft(
        ctx.db,
        scope,
        input.conversationId,
      )
      const draft = await readSetupDraft(ctx.db, draftId)
      const current = draft.entities.find((entity) => entity.key === input.key)
      if (!current)
        throw new TRPCError({ code: "NOT_FOUND", message: "Record not found." })
      if (current.state === "COMMITTED")
        throw new TRPCError({
          code: "CONFLICT",
          message: "This record was already added to your business.",
        })
      if (setupEntityKind(input.payload) !== current.kind)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "A record cannot change type.",
        })
      const sanitized = sanitizeVocabulary(input.payload).payload
      const payload =
        sanitized.kind === "product"
          ? prepareProductCategory(
              prepareProductPayload(
                sanitized,
                ctx.tenantContext?.activeStore?.currencyCode ??
                  ctx.tenantContext?.tenant.currencyCode ??
                  "",
              ),
            )
          : sanitized
      const previous = z
        .array(setupOpenQuestionSchema)
        .catch([])
        .parse(current.openQuestions)
      const derived = deriveSetupEntityState(
        payload,
        previous.filter((question: SetupOpenQuestion) => !question.required),
      )
      return upsertSetupDraftEntities(ctx.db, {
        draftId,
        entities: [
          {
            key: input.key,
            kind: current.kind,
            state: derived.state,
            payload,
            source: (current.source ?? null) as never,
            openQuestions: derived.questions,
          },
        ],
      })
    }),

  setEntityState: protectedProcedure
    .input(
      z.object({
        conversationId: conversationIdSchema,
        keys: keysSchema,
        state: z.enum(["CONFIRMED", "PROPOSED", "SKIPPED"]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const scope = requireSetupAssistantScope(ctx)
      const { draftId } = await requireDraft(
        ctx.db,
        scope,
        input.conversationId,
      )
      if (input.state !== "PROPOSED")
        return setSetupDraftEntityStates(ctx.db, {
          draftId,
          keys: input.keys,
          state: input.state,
        })
      // Reopening recomputes readiness so a record missing a price stays unconfirmable.
      const draft = await readSetupDraft(ctx.db, draftId)
      const groups = { NEEDS_INPUT: [] as string[], PROPOSED: [] as string[] }
      for (const entity of draft.entities) {
        if (!input.keys.includes(entity.key)) continue
        const payload = setupEntityPayloadSchema.safeParse(entity.payload)
        if (!payload.success) continue
        groups[deriveSetupEntityState(payload.data, []).state].push(entity.key)
      }
      let result = { revision: draft.revision, updated: 0 }
      for (const [state, keys] of Object.entries(groups) as Array<
        ["NEEDS_INPUT" | "PROPOSED", string[]]
      >) {
        if (keys.length === 0) continue
        const next = await setSetupDraftEntityStates(ctx.db, {
          draftId,
          keys,
          state,
        })
        result = {
          revision: next.revision,
          updated: result.updated + next.updated,
        }
      }
      return result
    }),

  removeEntities: protectedProcedure
    .input(z.object({ conversationId: conversationIdSchema, keys: keysSchema }))
    .mutation(async ({ ctx, input }) => {
      const scope = requireSetupAssistantScope(ctx)
      const { draftId } = await requireDraft(
        ctx.db,
        scope,
        input.conversationId,
      )
      return removeSetupDraftEntities(ctx.db, { draftId, keys: input.keys })
    }),

  /** Adds confirmed records to the business in bounded batches; call until remaining is 0. */
  commit: protectedProcedure
    .input(
      z.object({
        conversationId: conversationIdSchema,
        /** Add only these records, e.g. one product from the chat. */
        keys: keysSchema.optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const scope = requireSetupAssistantScope(ctx)
      const { conversation, draftId } = await requireDraft(
        ctx.db,
        scope,
        input.conversationId,
      )
      if (conversation.status !== "ACTIVE")
        throw new TRPCError({
          code: "CONFLICT",
          message: "Resume the setup assistant before adding records.",
        })
      const outcome = await commitSetupDraft(
        ctx.db,
        { ...scope, conversationId: conversation.id },
        draftId,
        undefined,
        { keys: input.keys },
      ).catch((error: unknown) => {
        console.error("[setup-commit] batch failed", {
          requestId: ctx.requestId,
          ...describeCommitError(error),
        })
        throw error
      })
      const analytics = assistantAnalyticsContext(ctx)
      if (analytics.origin) {
        try {
          const savedDraft = await readSetupDraft(ctx.db, draftId)
          const actions: Record<string, AssistantSignal["action"]> = {
            PRODUCT: "product_create",
            SERVICE: "service_create",
            CUSTOMER: "customer_create",
            MONEY_ACCOUNT: "money_account_create",
          }
          for (const result of outcome.results) {
            const entity = savedDraft.entities.find(
              (entry) => entry.key === result.key,
            )
            const action = entity ? actions[entity.kind] : undefined
            if (result.state !== "COMMITTED" || !result.recordId || !action)
              continue
            await recordDashboardOutcome({
              headers: ctx.requestHeaders,
              principal: analytics.principal,
              path: "setupAssistant.commit",
              output: null,
              requestId: ctx.requestId,
              commandId: result.recordId,
              signal: { action, phase: "completed", item_count: 1 },
            })
          }
        } catch {
          /* Committed records remain successful if optional analytics fails. */
        }
      }
      if (
        !outcome.interrupted &&
        outcome.remaining === 0 &&
        outcome.results.length > 0
      ) {
        const draft = await readSetupDraft(ctx.db, draftId)
        const committed = draft.entities.filter(
          (entity) => entity.state === "COMMITTED",
        )
        await appendAssistantMessage(ctx.db, {
          conversationId: conversation.id,
          message: {
            ...setupCommitSummaryMessage({
              products: committed.filter(
                (entity) =>
                  entity.kind === "PRODUCT" && !isInternalUse(entity.payload),
              ).length,
              services: committed.filter((entity) => entity.kind === "SERVICE")
                .length,
              internalUse: committed.filter(
                (entity) =>
                  entity.kind === "PRODUCT" && isInternalUse(entity.payload),
              ).length,
              customers: committed.filter(
                (entity) => entity.kind === "CUSTOMER",
              ).length,
              moneyAccounts: committed.filter(
                (entity) => entity.kind === "MONEY_ACCOUNT",
              ).length,
              balancesPending: committed.filter((entity) =>
                isOpeningBalancePending(entity.errorCode),
              ).length,
              failed: draft.entities.filter(
                (entity) => entity.state === "FAILED",
              ).length,
              followUp: summarizeSetupFollowUp(draft.entities),
              mediaEnabled: true,
              // Adding a product from the chat leads straight into the rest of the list.
              inviteMore:
                input.keys !== undefined &&
                outcome.results.some(
                  (result) =>
                    result.state === "COMMITTED" &&
                    committed.some(
                      (entity) =>
                        entity.key === result.key &&
                        (entity.kind === "SERVICE" ||
                          (entity.kind === "PRODUCT" &&
                            !isInternalUse(entity.payload))),
                    ),
                ),
            }),
            id: newAssistantMessageId(),
          },
        })
      }
      return outcome
    }),
})
