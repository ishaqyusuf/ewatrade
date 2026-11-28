import {
  type EwaTradeRole,
  canManageTenant,
  normalizeRole,
} from "@ewatrade/auth/roles"
import { readStorefrontStatus } from "@ewatrade/db/storefront-status"
import { isWebsiteDomainsLaunchApproved } from "@ewatrade/db/website-domains-launch-gate"
import {
  attachPreviewStorefrontHost,
  buildInternalTenantHostname,
  isHostedPreviewQaStorefrontHost,
} from "@ewatrade/utils"
import { TRPCError } from "@trpc/server"
import {
  storefrontContentGenerateSchema,
  storefrontContentIdSchema,
  storefrontContentSiteSchema,
} from "../../schemas/storefront-content"
import {
  cancelStorefrontContent,
  readStorefrontContent,
  readStorefrontContentContext,
  requestStorefrontContent,
} from "../../storefront/content-commands"

import {
  storefrontAcceptDesignSchema,
  storefrontGenerateSchema,
  storefrontGenerationIdSchema,
  storefrontHistorySchema,
  storefrontInitializeSchema,
  storefrontPreviewSchema,
  storefrontPublishSchema,
  storefrontRollbackSchema,
  storefrontSaveDraftSchema,
} from "../../schemas/storefront"
import {
  acceptStorefrontDesign,
  cancelStorefrontGeneration,
  initializeStorefront,
  listStorefrontHistory,
  previewStorefrontDraft,
  publishStorefront,
  readStorefrontDraft,
  readStorefrontGeneration,
  readStorefrontGenerations,
  readStorefrontReadiness,
  requestStorefrontGeneration,
  rollbackStorefront,
  saveStorefrontDraft,
  startStorefrontPreview,
} from "../../storefront/site-commands"
import { createTRPCRouter, protectedProcedure } from "../init"

/** Preview hands out `<slug>-qa` platform links; give each published one a route. */
async function attachHostedPreviewStoreHost(tenantSlug: string) {
  const hostname = buildInternalTenantHostname({
    tenantSlug,
    surface: "storefront",
    platformDomain: process.env.NEXT_PUBLIC_PLATFORM_DOMAIN ?? "ewatrade.com",
  })
  if (!isHostedPreviewQaStorefrontHost(hostname, process.env)) return
  const attached = await attachPreviewStorefrontHost(hostname)
  if (!attached.ok)
    console.warn(
      "[storefront] Preview store host not attached:",
      attached.error,
    )
}

/**
 * Thin storefront router. This early role check only fails fast; each command
 * rechecks fresh Owner/Admin membership, Store and plan inside its transaction.
 * Scoped staff are denied by the fail-closed staff procedure policy.
 */
const storefrontProcedure = protectedProcedure.use(({ ctx, next }) => {
  const role = normalizeRole(
    ctx.tenantContext.membership.role,
  ) as EwaTradeRole | null
  if (!role || !canManageTenant(role))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Only business Owners and Admins can manage the storefront.",
    })
  return next({
    ctx: {
      actor: {
        tenantId: ctx.tenantContext.tenant.id,
        actorUserId: ctx.session.user.id,
      },
    },
  })
})

export const storefrontRouter = createTRPCRouter({
  contentContext: storefrontProcedure
    .input(storefrontContentSiteSchema)
    .query(({ ctx, input }) =>
      readStorefrontContentContext(ctx.db, ctx.actor, input),
    ),
  generateContent: storefrontProcedure
    .input(storefrontContentGenerateSchema)
    .mutation(({ ctx, input }) =>
      requestStorefrontContent(ctx.db, ctx.actor, input),
    ),
  contentGeneration: storefrontProcedure
    .input(storefrontContentIdSchema)
    .query(({ ctx, input }) => readStorefrontContent(ctx.db, ctx.actor, input)),
  cancelContentGeneration: storefrontProcedure
    .input(storefrontContentIdSchema)
    .mutation(({ ctx, input }) =>
      cancelStorefrontContent(ctx.db, ctx.actor, input),
    ),
  acceptDesign: storefrontProcedure
    .input(storefrontAcceptDesignSchema)
    .mutation(({ ctx, input }) =>
      acceptStorefrontDesign(ctx.db, ctx.actor, input),
    ),
  generation: storefrontProcedure
    .input(storefrontGenerationIdSchema)
    .query(({ ctx, input }) =>
      readStorefrontGeneration(ctx.db, ctx.actor, input),
    ),
  generations: storefrontProcedure.query(({ ctx }) =>
    readStorefrontGenerations(ctx.db, ctx.actor),
  ),
  generate: storefrontProcedure
    .input(storefrontGenerateSchema)
    .mutation(({ ctx, input }) =>
      requestStorefrontGeneration(ctx.db, ctx.actor, input),
    ),
  cancelGeneration: storefrontProcedure
    .input(storefrontGenerationIdSchema)
    .mutation(({ ctx, input }) =>
      cancelStorefrontGeneration(ctx.db, ctx.actor, input),
    ),
  draft: storefrontProcedure.query(({ ctx }) =>
    readStorefrontDraft(ctx.db, ctx.actor),
  ),
  preview: storefrontProcedure
    .input(storefrontPreviewSchema)
    .query(({ ctx, input }) =>
      previewStorefrontDraft(ctx.db, ctx.actor, input),
    ),
  previewSession: storefrontProcedure.mutation(({ ctx }) =>
    startStorefrontPreview(ctx.db, ctx.actor),
  ),
  /** Cheap shared status for Overview, mobile Home and the assistant (≤4 SQL). */
  status: storefrontProcedure.query(async ({ ctx }) => {
    const { tenant, stores } = ctx.tenantContext
    const status = await readStorefrontStatus(ctx.db, {
      tenantId: tenant.id,
      storeIds: stores.map((store) => store.id),
      domainsEnabled: isWebsiteDomainsLaunchApproved(),
    })
    const platformUrl = `https://${buildInternalTenantHostname({
      tenantSlug: tenant.slug,
      surface: "storefront",
      platformDomain: process.env.NEXT_PUBLIC_PLATFORM_DOMAIN ?? "ewatrade.com",
    })}`
    return {
      ...status,
      publishedAt: status.publishedAt?.toISOString() ?? null,
      /** Where customers should go: the active custom domain, else the free address. */
      url: status.customDomain ? `https://${status.customDomain}` : platformUrl,
      platformUrl,
    }
  }),
  readiness: storefrontProcedure.query(({ ctx }) =>
    readStorefrontReadiness(ctx.db, ctx.actor),
  ),
  history: storefrontProcedure
    .input(storefrontHistorySchema)
    .query(({ ctx, input }) =>
      listStorefrontHistory(ctx.db, ctx.actor, input.take),
    ),
  initialize: storefrontProcedure
    .input(storefrontInitializeSchema)
    .mutation(({ ctx, input }) =>
      initializeStorefront(ctx.db, ctx.actor, input),
    ),
  saveDraft: storefrontProcedure
    .input(storefrontSaveDraftSchema)
    .mutation(({ ctx, input }) =>
      saveStorefrontDraft(ctx.db, ctx.actor, input),
    ),
  publish: storefrontProcedure
    .input(storefrontPublishSchema)
    .mutation(async ({ ctx, input }) => {
      const result = await publishStorefront(ctx.db, ctx.actor, input)
      if (result.ok)
        await attachHostedPreviewStoreHost(ctx.tenantContext.tenant.slug)
      return result
    }),
  rollback: storefrontProcedure
    .input(storefrontRollbackSchema)
    .mutation(({ ctx, input }) => rollbackStorefront(ctx.db, ctx.actor, input)),
})
