import { ASSISTANT_RUNTIME_CONFIGURATION_KEY } from "@ewatrade/ai/runtime-config"
import { isCatalogAiProviderConfigured } from "@ewatrade/catalog/image-generation-openai"
import { CatalogPhotoStorageError } from "@ewatrade/catalog/photo-contracts"
import { CatalogPhotoProcessingError } from "@ewatrade/catalog/photo-processing"
import { isCatalogPhotoReviewConfigured } from "@ewatrade/catalog/photo-review-openai"
import { CatalogPhotoUploadError } from "@ewatrade/catalog/photo-upload"
import {
  recordAssistantMessageUsage,
  requireAdultLiveAiAccount,
  reserveAssistantBudget,
} from "@ewatrade/db/assistant"
import {
  CatalogAiError,
  cancelCatalogAiImages,
  deleteCatalogAiRefinement,
  listCatalogAiSuggestionCandidates,
  readCatalogAiImages,
  readCatalogAiSources,
  readCatalogAiVersions,
  startCatalogAiImage,
  startCatalogAiImageBatch,
} from "@ewatrade/db/catalog-ai-images"
import { CatalogPhotoError } from "@ewatrade/db/catalog-photos"
import { enqueueCatalogAiImage } from "@ewatrade/jobs/catalog-ai-images"
import { QaProviderPolicyError } from "@ewatrade/utils/qa-provider-policy"
import { TRPCError } from "@trpc/server"
import {
  generalBudgetScopeKey,
  resolveGeneralBudgetLimits,
} from "../../assistant/general-allowance"
import { resolveGeneralAssistantModel } from "../../assistant/model-resolution"
import {
  chooseCatalogAiSuggestions,
  rehearsalCatalogAiSuggestions,
} from "../../catalog/ai-image-suggestions"
import { catalogPhotoActorScope } from "../../catalog/photo-access"
import { useCatalogAiSuggestion } from "../../catalog/photo-reuse"
import {
  catalogAiCancelSchema,
  catalogAiContextSchema,
  catalogAiDeleteVersionSchema,
  catalogAiStartBatchSchema,
  catalogAiStartSchema,
  catalogAiSuggestionsSchema,
  catalogAiUseSuggestionSchema,
  catalogAiVersionsSchema,
} from "../../schemas/catalog-ai-images"
import { createTRPCRouter, protectedProcedure } from "../init"
import { catalogPhotoTRPCError } from "./catalog-photos"
async function command<T>(run: () => Promise<T>) {
  try {
    return await run()
  } catch (error) {
    if (error instanceof CatalogPhotoError) throw catalogPhotoTRPCError(error)
    if (error instanceof CatalogAiError) {
      const code = {
        BAD_REQUEST: "BAD_REQUEST",
        FORBIDDEN: "FORBIDDEN",
        CONFLICT: "CONFLICT",
        UNAVAILABLE: "PRECONDITION_FAILED",
        LIMIT: "TOO_MANY_REQUESTS",
        NOT_FOUND: "NOT_FOUND",
      } as const
      throw new TRPCError({ code: code[error.code], message: error.message })
    }
    if (
      error instanceof CatalogPhotoStorageError ||
      error instanceof CatalogPhotoUploadError ||
      error instanceof CatalogPhotoProcessingError ||
      error instanceof QaProviderPolicyError
    )
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: error.message,
      })
    throw error
  }
}
function configured() {
  return (
    isCatalogAiProviderConfigured() &&
    isCatalogPhotoReviewConfigured() &&
    !!process.env.BLOB_STORE_ID?.trim()
  )
}
export const catalogAiImagesRouter = createTRPCRouter({
  state: protectedProcedure
    .input(catalogAiContextSchema)
    .query(({ ctx, input }) =>
      command(async () => ({
        ...(await readCatalogAiImages(ctx.db, {
          ...input,
          ...catalogPhotoActorScope(ctx, input.storeId),
        })),
        configured: configured(),
      })),
    ),
  start: protectedProcedure
    .input(catalogAiStartSchema)
    .mutation(({ ctx, input }) =>
      command(async () => {
        const scope = catalogPhotoActorScope(ctx, input.storeId)
        if (!configured())
          throw new CatalogAiError(
            "UNAVAILABLE",
            "AI image generation is not configured yet.",
          )
        const job = await startCatalogAiImage(ctx.db, { ...input, ...scope })
        if (job.state === "QUEUED")
          await enqueueCatalogAiImage(job.id).catch(() => undefined)
        return job
      }),
    ),
  startBatch: protectedProcedure
    .input(catalogAiStartBatchSchema)
    .mutation(({ ctx, input }) =>
      command(async () => {
        const scope = catalogPhotoActorScope(ctx, input.storeId)
        if (!configured())
          throw new CatalogAiError(
            "UNAVAILABLE",
            "AI image generation is not configured yet.",
          )
        const jobs = await startCatalogAiImageBatch(ctx.db, {
          ...input,
          ...scope,
        })
        const next = jobs.find((job) => job.state === "QUEUED")
        if (next) await enqueueCatalogAiImage(next.id).catch(() => undefined)
        return jobs
      }),
    ),
  cancel: protectedProcedure
    .input(catalogAiCancelSchema)
    .mutation(({ ctx, input }) =>
      command(() =>
        cancelCatalogAiImages(ctx.db, {
          ...input,
          ...catalogPhotoActorScope(ctx, input.storeId),
        }),
      ),
    ),
  sources: protectedProcedure
    .input(
      catalogAiVersionsSchema.omit({ assetId: true }).extend({
        assetIds:
          catalogAiDeleteVersionSchema.shape.expectedVersionAssetIds.max(8),
      }),
    )
    .query(({ ctx, input }) =>
      command(() =>
        readCatalogAiSources(ctx.db, {
          ...input,
          ...catalogPhotoActorScope(ctx, input.storeId),
        }),
      ),
    ),
  versions: protectedProcedure
    .input(catalogAiVersionsSchema)
    .query(({ ctx, input }) =>
      command(() =>
        readCatalogAiVersions(ctx.db, {
          ...input,
          ...catalogPhotoActorScope(ctx, input.storeId),
        }),
      ),
    ),
  deleteRefinement: protectedProcedure
    .input(catalogAiDeleteVersionSchema)
    .mutation(({ ctx, input }) =>
      command(() =>
        deleteCatalogAiRefinement(ctx.db, {
          ...input,
          ...catalogPhotoActorScope(ctx, input.storeId),
        }),
      ),
    ),
  /**
   * Suggested public AI images for the item being edited. Candidates come from
   * the database (same kind, category or a shared word); one forced tool call
   * picks IDs from that list. No candidates or no AI means no suggestions.
   */
  suggestions: protectedProcedure
    .input(catalogAiSuggestionsSchema)
    .query(({ ctx, input }) =>
      command(async () => {
        const scope = catalogPhotoActorScope(ctx, input.storeId)
        const none = { assetIds: [] as string[] }
        if (!input.facts.name.trim()) return none
        const tenant = await ctx.db.tenant.findUniqueOrThrow({
          where: { id: scope.tenantId },
          select: { dataClassification: true },
        })
        const candidates = await listCatalogAiSuggestionCandidates(ctx.db, {
          tenantId: scope.tenantId,
          dataClassification: tenant.dataClassification,
          facts: input.facts,
          excludeAssetIds: input.assetIds,
        })
        if (candidates.length === 0) return none
        const model = await resolveGeneralAssistantModel({
          dataClassification: tenant.dataClassification,
          authorizeLiveAi: () =>
            requireAdultLiveAiAccount(ctx.db, scope.actorUserId),
          readRuntimeConfiguration: async () =>
            (
              await ctx.db.systemConfiguration.findUnique({
                where: { key: ASSISTANT_RUNTIME_CONFIGURATION_KEY },
                select: { value: true },
              })
            )?.value,
        }).catch(() => null)
        if (!model) return none
        if (model.rehearsal)
          return { assetIds: rehearsalCatalogAiSuggestions(candidates) }
        const budgetNow = new Date()
        const budgetScopeKey = generalBudgetScopeKey(scope, budgetNow)
        const budget = await reserveAssistantBudget(ctx.db, {
          scopeKey: budgetScopeKey,
          limits: await resolveGeneralBudgetLimits(ctx.db, scope, budgetNow),
        })
        if (!budget.allowed) return none
        const started = Date.now()
        let outcome: "success" | "failed" = "failed"
        let usage: Awaited<
          ReturnType<typeof chooseCatalogAiSuggestions>
        >["usage"]
        try {
          const chosen = await chooseCatalogAiSuggestions(
            { facts: input.facts, candidates },
            { model },
          )
          outcome = "success"
          usage = chosen.usage
          return { assetIds: chosen.assetIds }
        } catch {
          return none
        } finally {
          await recordAssistantMessageUsage(ctx.db, {
            tenantId: scope.tenantId,
            actorUserId: scope.actorUserId,
            requestClass: "catalog_image_suggestion",
            provider: model.provider,
            model: model.modelId,
            outcome,
            durationMs: Date.now() - started,
            inputTokens: usage?.inputTokens,
            outputTokens: usage?.outputTokens,
            totalTokens: usage?.totalTokens,
            budgetScopeKey,
          }).catch(() => undefined)
        }
      }),
    ),
  /** Copies a suggested image onto a new private draft for this item. */
  useSuggestion: protectedProcedure
    .input(catalogAiUseSuggestionSchema)
    .mutation(({ ctx, input }) =>
      command(() =>
        useCatalogAiSuggestion(ctx.db, {
          target: catalogPhotoActorScope(ctx, input.storeId),
          assetId: input.assetId,
          clientOperationId: input.clientOperationId,
        }),
      ),
    ),
})
