import {
  CatalogError,
  CommerceQuoteError,
  ServiceCommercePolicyError,
  acceptServiceQuote,
  createCustomerTrackingAccess,
  createServiceRequestForm,
  createStaffServiceQuote,
  ensureStorefrontQuoteAcceptanceLink,
  getPublicServiceQuote,
  getPublicServiceRequestForm,
  getPublicServiceTracking,
  getServiceTrackingAvailability,
  issueServiceQuote,
  listServiceRequestForms,
  listServiceRequests,
  revokeCustomerTrackingAccess,
  selectServiceQuoteOption,
  submitPublicServiceRequest,
  updateServiceRequestDisposition,
} from "@ewatrade/db/queries"
import { AppError, ruleRejectedError } from "@ewatrade/errors"
import { TRPCError } from "@trpc/server"

import {
  publicServiceQuoteAcceptSchema,
  publicServiceQuoteOptionSelectSchema,
  publicServiceQuoteSchema,
  publicServiceRequestFormSchema,
  publicServiceRequestSubmitSchema,
  publicServiceTrackingSchema,
  serviceJobGetSchema,
  serviceQuoteIssueSchema,
  serviceRequestDispositionSchema,
  serviceRequestFormCreateSchema,
  serviceRequestFormListSchema,
  serviceRequestListSchema,
  serviceTrackingCreateSchema,
  serviceTrackingRevokeSchema,
  staffServiceQuoteSchema,
} from "../../schemas/services"
import { createTRPCRouter, protectedProcedure, publicProcedure } from "../init"
import {
  assertServiceManager,
  resolveServiceStoreId,
} from "./service-permissions"

const TRACKING_UNAVAILABLE =
  "Tracking pages aren't open for this business yet. Online service requests and tracking need Service Commerce turned on first."

function publicFailure(cause: unknown) {
  return new TRPCError({
    cause: new AppError({ cause, code: "CUSTOMER_ACCESS_DENIED" }),
    code: "NOT_FOUND",
    message: "This public Service action is unavailable.",
  })
}

function isPublicFailure(error: unknown) {
  return (
    error instanceof CatalogError || error instanceof ServiceCommercePolicyError
  )
}

function mapProtectedPolicyError(error: unknown): never {
  if (error instanceof ServiceCommercePolicyError) {
    throw new TRPCError({ code: "FORBIDDEN", cause: ruleRejectedError(error) })
  }
  if (error instanceof CommerceQuoteError || error instanceof CatalogError)
    throw new TRPCError({
      code: "BAD_REQUEST",
      cause: ruleRejectedError(error),
    })
  throw error
}

export const serviceAccessRouter = createTRPCRouter({
  createStaffQuote: protectedProcedure
    .input(staffServiceQuoteSchema)
    .mutation(async ({ ctx, input }) => {
      assertServiceManager(ctx.tenantContext.membership.role)
      try {
        return await createStaffServiceQuote(ctx.db, {
          ...input,
          actorUserId: ctx.session.user.id,
          tenantId: ctx.tenantContext.tenant.id,
          storeId: resolveServiceStoreId(
            ctx.tenantContext.stores,
            ctx.tenantContext.activeStore,
            input.storeId,
          ),
        })
      } catch (error) {
        mapProtectedPolicyError(error)
      }
    }),
  quote: publicProcedure
    .input(publicServiceQuoteSchema)
    .query(async ({ ctx, input }) => {
      try {
        return await getPublicServiceQuote(ctx.db, input)
      } catch (error) {
        if (isPublicFailure(error)) throw publicFailure(error)
        throw error
      }
    }),

  requestForm: publicProcedure
    .input(publicServiceRequestFormSchema)
    .query(async ({ ctx, input }) => {
      try {
        return await getPublicServiceRequestForm(ctx.db, input)
      } catch (error) {
        if (isPublicFailure(error)) throw publicFailure(error)
        throw error
      }
    }),

  acceptQuote: publicProcedure
    .input(publicServiceQuoteAcceptSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        const accepted = await acceptServiceQuote(ctx.db, {
          actorUserId: "public_quote_acceptance",
          ...input,
        })
        // Storefront service quotes get their bank-transfer link at once, so
        // the customer's receipt can show how to pay without waiting.
        const orderId = (accepted as { orderId?: string } | null)?.orderId
        if (orderId)
          await ensureStorefrontQuoteAcceptanceLink(ctx.db, { orderId }).catch(
            (error) =>
              console.error("storefront quote payment link failed", error),
          )
        return accepted
      } catch (error) {
        if (isPublicFailure(error)) throw publicFailure(error)
        throw error
      }
    }),

  selectQuoteOption: publicProcedure
    .input(publicServiceQuoteOptionSelectSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await selectServiceQuoteOption(ctx.db, input)
      } catch (error) {
        if (isPublicFailure(error)) throw publicFailure(error)
        throw error
      }
    }),

  createRequestForm: protectedProcedure
    .input(serviceRequestFormCreateSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        assertServiceManager(ctx.tenantContext.membership.role)
        const storeId = resolveServiceStoreId(
          ctx.tenantContext.stores,
          ctx.tenantContext.activeStore,
          input.storeId,
        )
        return await createServiceRequestForm(ctx.db, {
          actorUserId: ctx.session.user.id,
          ...input,
          storeId,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        mapProtectedPolicyError(error)
      }
    }),

  createTracking: protectedProcedure
    .input(serviceTrackingCreateSchema)
    .mutation(async ({ ctx, input }) => {
      assertServiceManager(ctx.tenantContext.membership.role)
      try {
        // A link the public page would refuse is never issued.
        const { available } = await getServiceTrackingAvailability(ctx.db, {
          actorUserId: ctx.session.user.id,
          jobId: input.jobId,
          tenantId: ctx.tenantContext.tenant.id,
        })
        if (!available)
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: TRACKING_UNAVAILABLE,
          })
        return await createCustomerTrackingAccess(ctx.db, {
          actorUserId: ctx.session.user.id,
          ...input,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof TRPCError) throw error
        mapProtectedPolicyError(error)
      }
    }),

  /** Whether customer tracking pages open for this job's store right now. */
  trackingAvailability: protectedProcedure
    .input(serviceJobGetSchema)
    .query(async ({ ctx, input }) => {
      assertServiceManager(ctx.tenantContext.membership.role)
      try {
        const { available } = await getServiceTrackingAvailability(ctx.db, {
          actorUserId: ctx.session.user.id,
          jobId: input.jobId,
          tenantId: ctx.tenantContext.tenant.id,
        })
        return available
          ? { available: true as const, reason: null }
          : { available: false as const, reason: TRACKING_UNAVAILABLE }
      } catch (error) {
        mapProtectedPolicyError(error)
      }
    }),

  issueQuote: protectedProcedure
    .input(serviceQuoteIssueSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        assertServiceManager(ctx.tenantContext.membership.role)
        const storeId = resolveServiceStoreId(
          ctx.tenantContext.stores,
          ctx.tenantContext.activeStore,
          input.storeId,
        )
        return await issueServiceQuote(ctx.db, {
          actorUserId: ctx.session.user.id,
          ...input,
          storeId,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        mapProtectedPolicyError(error)
      }
    }),

  requestForms: protectedProcedure
    .input(serviceRequestFormListSchema)
    .query(({ ctx, input }) => {
      assertServiceManager(ctx.tenantContext.membership.role)
      return listServiceRequestForms(ctx.db, {
        ...input,
        tenantId: ctx.tenantContext.tenant.id,
      })
    }),

  requests: protectedProcedure
    .input(serviceRequestListSchema)
    .query(({ ctx, input }) => {
      assertServiceManager(ctx.tenantContext.membership.role)
      return listServiceRequests(ctx.db, {
        ...input,
        tenantId: ctx.tenantContext.tenant.id,
      })
    }),

  revokeTracking: protectedProcedure
    .input(serviceTrackingRevokeSchema)
    .mutation(({ ctx, input }) => {
      assertServiceManager(ctx.tenantContext.membership.role)
      return revokeCustomerTrackingAccess(ctx.db, {
        actorUserId: ctx.session.user.id,
        ...input,
        tenantId: ctx.tenantContext.tenant.id,
      })
    }),

  submitRequest: publicProcedure
    .input(publicServiceRequestSubmitSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await submitPublicServiceRequest(ctx.db, input)
      } catch (error) {
        if (isPublicFailure(error)) throw publicFailure(error)
        throw error
      }
    }),

  tracking: publicProcedure
    .input(publicServiceTrackingSchema)
    .query(async ({ ctx, input }) => {
      try {
        return await getPublicServiceTracking(ctx.db, input)
      } catch (error) {
        if (isPublicFailure(error)) throw publicFailure(error)
        throw error
      }
    }),

  updateRequest: protectedProcedure
    .input(serviceRequestDispositionSchema)
    .mutation(({ ctx, input }) => {
      assertServiceManager(ctx.tenantContext.membership.role)
      return updateServiceRequestDisposition(ctx.db, {
        ...input,
        storeId: resolveServiceStoreId(
          ctx.tenantContext.stores,
          ctx.tenantContext.activeStore,
          input.storeId,
        ),
        tenantId: ctx.tenantContext.tenant.id,
      })
    }),
})
