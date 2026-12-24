import {
  type EwaTradeRole,
  canManageTenant,
  normalizeRole,
} from "@ewatrade/auth/roles"
import { getStorefrontAnalyticsSalesReport } from "@ewatrade/db/storefront-analytics-sales"
import { isQaAnalyticsPrincipal } from "@ewatrade/events/qa-policy-server"
import {
  type StorefrontLiveCartDetail,
  type StorefrontLiveSummaryDto,
  getSharedStorefrontLiveStore,
  liveTenantApproved,
} from "@ewatrade/events/storefront-live-store"
import {
  STOREFRONT_SUMMARY_MAX_DAYS,
  fetchStorefrontTrafficSummary,
} from "@ewatrade/events/storefront-reporting"
import { TRPCError } from "@trpc/server"
import { z } from "zod"
import { createTRPCRouter, protectedProcedure } from "../init"

const MAX_RANGE_MS = STOREFRONT_SUMMARY_MAX_DAYS * 24 * 60 * 60 * 1000

const isoDateTime = z.string().datetime()

function assertStorefrontAnalyticsAccess(role: EwaTradeRole | string) {
  const normalized = normalizeRole(role)
  if (!normalized || !canManageTenant(normalized)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Only business owners and admins can view storefront analytics.",
    })
  }
}

function parseValidatedWindow(input: {
  from: string
  before: string
  granularity?: "hour" | "day"
}) {
  const from = new Date(input.from)
  const before = new Date(input.before)
  if (
    Number.isNaN(from.getTime()) ||
    Number.isNaN(before.getTime()) ||
    from >= before
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "The reporting date range is invalid.",
    })
  }
  const durationMs = before.getTime() - from.getTime()
  if (durationMs > MAX_RANGE_MS) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Date ranges cannot exceed ${STOREFRONT_SUMMARY_MAX_DAYS} days.`,
    })
  }
  const granularity: "hour" | "day" =
    input.granularity ?? (durationMs <= 26 * 60 * 60 * 1000 ? "hour" : "day")
  if (granularity === "hour" && durationMs > 26 * 3600000)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Hourly reports require a single business day.",
    })
  // Today compares midnight -> as-of with yesterday's same elapsed window; multi-day compares equal preceding window.
  const shiftMs = granularity === "hour" ? 24 * 60 * 60 * 1000 : durationMs
  const previousFrom = new Date(from.getTime() - shiftMs)
  const previousBefore = new Date(before.getTime() - shiftMs)
  return { from, before, previousFrom, previousBefore, granularity }
}

const summaryInputSchema = z
  .object({
    from: isoDateTime,
    before: isoDateTime,
    granularity: z.enum(["hour", "day"]).optional(),
    bypassCache: z.boolean().optional(),
  })
  .strict()

const salesInputSchema = z
  .object({
    from: isoDateTime,
    before: isoDateTime,
    granularity: z.enum(["hour", "day"]).optional(),
    sort: z.enum(["units", "value"]).optional(),
    cursor: z.string().min(1).max(200).nullable().optional(),
    limit: z.number().int().min(1).max(20).optional(),
  })
  .strict()

const liveInputSchema = z
  .object({
    stage: z.enum(["all", "in_cart", "checking_out"]).optional(),
    catalogItemId: z.string().min(1).max(64).optional(),
    cursor: z.string().min(1).max(64).nullable().optional(),
    limit: z.number().int().min(1).max(20).optional(),
  })
  .strict()

const liveCartInputSchema = z
  .object({
    cartHandle: z.string().min(6).max(64),
  })
  .strict()

export type StorefrontLiveReportResult =
  | StorefrontLiveSummaryDto
  | { status: "no_storefront" }
  | { status: "not_configured" }
  | { status: "collection_disabled" }
  | { status: "unavailable"; retryable: true }

export const storefrontAnalyticsRouter = createTRPCRouter({
  summary: protectedProcedure
    .input(summaryInputSchema)
    .query(async ({ ctx, input }) => {
      assertStorefrontAnalyticsAccess(ctx.tenantContext.membership.role)
      const window = parseValidatedWindow(input)
      const tenant = ctx.tenantContext.tenant
      const timeZone = tenant.timezone ?? "UTC"
      const publishedSite = await ctx.db.site.findFirst({
        where: {
          tenantId: tenant.id,
          status: "PUBLISHED",
          activeReleaseId: { not: null },
        },
        select: { id: true },
      })
      const isQaTenant =
        tenant.dataClassification === "QA" ||
        isQaAnalyticsPrincipal({ email: ctx.session.user.email })

      return fetchStorefrontTrafficSummary({
        tenantId: tenant.id,
        hasPublishedStorefront: Boolean(publishedSite),
        isQaTenant,
        from: window.from,
        before: window.before,
        previousFrom: window.previousFrom,
        previousBefore: window.previousBefore,
        timeZone,
        granularity: window.granularity,
        bypassCache: input.bypassCache,
      })
    }),

  sales: protectedProcedure
    .input(salesInputSchema)
    .query(async ({ ctx, input }) => {
      assertStorefrontAnalyticsAccess(ctx.tenantContext.membership.role)
      const window = parseValidatedWindow(input)
      const tenant = ctx.tenantContext.tenant
      const timeZone = tenant.timezone ?? "UTC"
      return getStorefrontAnalyticsSalesReport(ctx.db, {
        tenantId: tenant.id,
        from: window.from,
        before: window.before,
        previousFrom: window.previousFrom,
        previousBefore: window.previousBefore,
        timeZone,
        sort: input.sort,
        cursor: input.cursor ?? null,
        limit: input.limit,
      })
    }),

  live: protectedProcedure
    .input(liveInputSchema)
    .query(async ({ ctx, input }): Promise<StorefrontLiveReportResult> => {
      assertStorefrontAnalyticsAccess(ctx.tenantContext.membership.role)

      const tenant = ctx.tenantContext.tenant
      const publishedSite = await ctx.db.site.findFirst({
        where: {
          tenantId: tenant.id,
          status: "PUBLISHED",
          activeReleaseId: { not: null },
        },
        select: { id: true },
      })
      if (!publishedSite) {
        return { status: "no_storefront" }
      }
      if (
        !liveTenantApproved(tenant.id) ||
        tenant.dataClassification === "QA" ||
        isQaAnalyticsPrincipal({ email: ctx.session.user.email })
      )
        return { status: "collection_disabled" }
      const store = getSharedStorefrontLiveStore()
      if (!store) {
        return { status: "not_configured" }
      }
      try {
        return await store.getLiveSummary(tenant.id, {
          stage: input.stage,
          catalogItemId: input.catalogItemId,
          cursor: input.cursor ?? null,
          limit: input.limit,
        })
      } catch {
        return { status: "unavailable", retryable: true }
      }
    }),

  liveCart: protectedProcedure
    .input(liveCartInputSchema)
    .query(async ({ ctx, input }): Promise<StorefrontLiveCartDetail | null> => {
      assertStorefrontAnalyticsAccess(ctx.tenantContext.membership.role)
      const tenant = ctx.tenantContext.tenant
      if (
        !/^cart_[a-f0-9]{16}$/.test(input.cartHandle) ||
        !liveTenantApproved(tenant.id) ||
        tenant.dataClassification === "QA" ||
        isQaAnalyticsPrincipal({ email: ctx.session.user.email })
      )
        return null
      const published = await ctx.db.site.findFirst({
        where: {
          tenantId: tenant.id,
          status: "PUBLISHED",
          activeReleaseId: { not: null },
        },
        select: { id: true },
      })
      if (!published) return null
      const store = getSharedStorefrontLiveStore()
      if (!store) return null
      try {
        return await store.getLiveCartDetail(
          ctx.tenantContext.tenant.id,
          input.cartHandle,
        )
      } catch {
        return null
      }
    }),
})
