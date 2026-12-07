import {
  type EwaTradeRole,
  canManageTenant,
  canOperatePos,
  normalizeRole,
} from "@ewatrade/auth/roles"
import {
  ProductReviewError,
  getMerchantItemReviewSummary,
  getMerchantProductReview,
  getMerchantReviewOverview,
  hideProductReview,
  listMerchantProductReviews,
  removeProductReviewReply,
  replyToProductReview,
  unhideProductReview,
} from "@ewatrade/db/queries"
import { TRPCError } from "@trpc/server"
import { ZodError, z } from "zod"
import { createTRPCRouter, protectedProcedure } from "../init"

/**
 * Business side of product reviews (RV-04/RV-05). Staff who handle orders can
 * read; Owners and Admins (storefront managers) reply, hide and show again.
 * Tenant comes only from the authenticated context; every write is a
 * compare-and-set on the review revision and is audited in the repository.
 */
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)

function role(ctx: { tenantContext: { membership: { role: string } } }) {
  return normalizeRole(ctx.tenantContext.membership.role) as EwaTradeRole | null
}

const readProcedure = protectedProcedure.use(({ ctx, next }) => {
  const current = role(ctx)
  if (!current || !canOperatePos(current))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You don't have access to product reviews.",
    })
  return next({
    ctx: {
      reviews: {
        tenantId: ctx.tenantContext.tenant.id,
        businessName: ctx.tenantContext.tenant.name,
        canManage: canManageTenant(current),
      },
    },
  })
})

const manageProcedure = protectedProcedure.use(({ ctx, next }) => {
  const current = role(ctx)
  if (!current || !canManageTenant(current))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Only business Owners and Admins can reply to or hide reviews.",
    })
  return next({
    ctx: {
      reviews: {
        tenantId: ctx.tenantContext.tenant.id,
        actorUserId: ctx.session.user.id,
      },
    },
  })
})

function mapError(error: unknown): never {
  if (error instanceof ProductReviewError)
    throw new TRPCError({
      code:
        error.code === "NOT_FOUND"
          ? "NOT_FOUND"
          : error.code === "STALE"
            ? "CONFLICT"
            : error.code === "RATE_LIMITED"
              ? "TOO_MANY_REQUESTS"
              : "BAD_REQUEST",
      message: error.message,
      cause: error,
    })
  if (error instanceof ZodError)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: error.issues[0]?.message ?? "Check the details and try again.",
      cause: error,
    })
  throw error
}

const filter = z.enum(["to_answer", "hidden", "all"])
const stars = z.number().int().min(1).max(5).nullish()
const revisionInput = z
  .object({ reviewId: id, expectedRevision: z.number().int().positive() })
  .strict()

export const productReviewsRouter = createTRPCRouter({
  /** Online store page row and the Reviews page header. */
  overview: readProcedure.query(async ({ ctx }) => ({
    ...(await getMerchantReviewOverview(ctx.db, {
      tenantId: ctx.reviews.tenantId,
    })),
    canManage: ctx.reviews.canManage,
  })),

  list: readProcedure
    .input(
      z
        .object({
          filter: filter.default("all"),
          catalogItemId: id.nullish(),
          stars,
          cursor: z.string().max(120).nullish(),
          limit: z.number().int().min(1).max(50).optional(),
        })
        .strict(),
    )
    .query(async ({ ctx, input }) => ({
      ...(await listMerchantProductReviews(ctx.db, {
        tenantId: ctx.reviews.tenantId,
        ...input,
      })),
      canManage: ctx.reviews.canManage,
    })),

  get: readProcedure
    .input(z.object({ reviewId: id }).strict())
    .query(async ({ ctx, input }) => {
      const review = await getMerchantProductReview(ctx.db, {
        tenantId: ctx.reviews.tenantId,
        reviewId: input.reviewId,
      })
      if (!review)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "This review isn't available.",
        })
      return {
        review,
        canManage: ctx.reviews.canManage,
        businessName: ctx.reviews.businessName,
      }
    }),

  /** Catalog item Reviews tab/section. */
  itemSummary: readProcedure
    .input(z.object({ catalogItemId: id }).strict())
    .query(async ({ ctx, input }) => {
      const item = await ctx.db.catalogItem.findFirst({
        where: { id: input.catalogItemId, tenantId: ctx.reviews.tenantId },
        select: { id: true },
      })
      if (!item)
        throw new TRPCError({ code: "NOT_FOUND", message: "Item not found." })
      return {
        ...(await getMerchantItemReviewSummary(ctx.db, {
          tenantId: ctx.reviews.tenantId,
          catalogItemId: input.catalogItemId,
        })),
        canManage: ctx.reviews.canManage,
      }
    }),

  reply: manageProcedure
    .input(revisionInput.extend({ reply: z.string().max(2_000) }).strict())
    .mutation(({ ctx, input }) =>
      replyToProductReview(ctx.db, { ...ctx.reviews, reply: input }).catch(
        mapError,
      ),
    ),

  removeReply: manageProcedure
    .input(revisionInput)
    .mutation(({ ctx, input }) =>
      removeProductReviewReply(ctx.db, { ...ctx.reviews, review: input }).catch(
        mapError,
      ),
    ),

  hide: manageProcedure
    .input(
      revisionInput
        .extend({
          reason: z.string().max(40),
          note: z.string().max(600).nullish(),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      hideProductReview(ctx.db, { ...ctx.reviews, hide: input }).catch(
        mapError,
      ),
    ),

  unhide: manageProcedure
    .input(revisionInput)
    .mutation(({ ctx, input }) =>
      unhideProductReview(ctx.db, { ...ctx.reviews, review: input }).catch(
        mapError,
      ),
    ),
})
