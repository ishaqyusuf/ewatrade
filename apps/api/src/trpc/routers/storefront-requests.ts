import {
  CatalogError,
  CommerceQuoteError,
  RetailOpsSubscriptionError,
  ServiceCommercePolicyError,
  StorefrontOrderError,
  acceptServiceQuote,
  cancelStorefrontRequest,
  completeStorefrontRequest,
  confirmStorefrontOrderRequest,
  countPendingStorefrontRequests,
  countStorefrontCustomerEmailSends,
  countStorefrontNotifications,
  ensureStorefrontPaymentLink,
  getStorefrontOrderRequestForStaff,
  issueStorefrontServiceQuote,
  listStorefrontNotifications,
  listStorefrontOrderRequests,
  listStorefrontServiceRequests,
  loadStorefrontRequestRecord,
  markStorefrontRequestReady,
  openQuoteAccess,
  readRetailOpsOrderAllowance,
  readStorefrontNotification,
  recordStorefrontCustomerEmailSend,
  retryStorefrontMerchantAlert,
  storefrontPaymentBankAccount,
  updateServiceRequestDisposition,
  updateStorefrontOrderRequestDisposition,
} from "@ewatrade/db/queries"
import {
  evaluateQaCustomerEmail,
  sendStorefrontCustomerEmail,
} from "@ewatrade/email"
import { ruleRejectedError } from "@ewatrade/errors"
import { storefrontCustomerEmailKinds } from "@ewatrade/storefront-contracts/lifecycle"
import { TRPCError } from "@trpc/server"
import { z } from "zod"
import {
  storefrontCustomerEmailInput,
  storefrontPaymentPageUrl,
  storefrontRequestDetail,
} from "../../storefront/request-lifecycle"
import { createTRPCRouter, protectedProcedure } from "../init"
import { assertCanOperateOrders } from "./orders"
import { assertServiceManager } from "./service-permissions"

/**
 * Business review of storefront requests. Staff identity and Store scope come only
 * from the authenticated tenant context; conversion uses the canonical Order writer.
 */
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const clientId = z.string().uuid()
const requestKind = z.enum(["order", "service"])
const lifecycleTarget = z.object({ kind: requestKind, requestId: id }).strict()

/** Orders need order access; service requests need service management. */
function assertKindAccess(
  ctx: { tenantContext: { membership: { role: string } } },
  kind: "order" | "service",
) {
  const role = ctx.tenantContext.membership.role as Parameters<
    typeof assertCanOperateOrders
  >[0]
  if (kind === "order") assertCanOperateOrders(role)
  else assertServiceManager(role as Parameters<typeof assertServiceManager>[0])
}

function linkResult(
  outcome: Awaited<ReturnType<typeof ensureStorefrontPaymentLink>>,
) {
  return outcome.status === "blocked"
    ? { paymentLink: null, paymentLinkBlocked: outcome.reason }
    : {
        paymentLink: {
          url: storefrontPaymentPageUrl(outcome.link),
          expiresAt: outcome.link.expiresAt,
          amountMinor: outcome.link.amountMinor,
        },
        paymentLinkBlocked: null,
      }
}

function publicDetail(
  detail: Awaited<ReturnType<typeof storefrontRequestDetail>>,
) {
  const { record: _record, ...rest } = detail
  return rest
}

function quoteSecret(env = process.env) {
  const value =
    env.STOREFRONT_QUOTE_ACCESS_SECRET ??
    env.BETTER_AUTH_SECRET ??
    env.AUTH_SECRET
  if (!value || value.length < 32)
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Quote links aren't configured.",
    })
  return value
}

function scope(ctx: {
  session: { user: { id: string } }
  tenantContext: { tenant: { id: string }; stores?: { id: string }[] | null }
}) {
  const storeIds = ctx.tenantContext.stores?.map((store) => store.id) ?? []
  if (!storeIds.length)
    throw new TRPCError({ code: "FORBIDDEN", message: "No Store access." })
  return {
    tenantId: ctx.tenantContext.tenant.id,
    storeIds,
    actorUserId: ctx.session.user.id,
  }
}

function mapError(error: unknown): never {
  // Same mapping as the service router: domain refusals are readable, not 500s.
  if (error instanceof ServiceCommercePolicyError)
    throw new TRPCError({ code: "FORBIDDEN", cause: ruleRejectedError(error) })
  // Plan caps (e.g. Free's monthly orders) carry server-authored upgrade text.
  if (error instanceof RetailOpsSubscriptionError)
    throw new TRPCError({
      code: "FORBIDDEN",
      message: error.publicMessage,
      cause: error,
    })
  if (error instanceof CommerceQuoteError || error instanceof CatalogError)
    throw new TRPCError({
      code: "BAD_REQUEST",
      cause: ruleRejectedError(error),
    })
  if (error instanceof StorefrontOrderError)
    throw new TRPCError({
      code:
        error.code === "NOT_FOUND"
          ? "NOT_FOUND"
          : error.code === "STALE" || error.code === "INVALID_STATE"
            ? "CONFLICT"
            : "BAD_REQUEST",
      message: error.message,
      cause: ruleRejectedError(error),
    })
  console.error("storefrontRequests unexpected error", error)
  throw error
}

export const storefrontRequestsRouter = createTRPCRouter({
  notificationCount: protectedProcedure.input(z.void()).query(({ ctx }) => {
    assertCanOperateOrders(ctx.tenantContext.membership.role)
    return countStorefrontNotifications(ctx.db, scope(ctx))
  }),
  notifications: protectedProcedure.query(({ ctx }) => {
    assertCanOperateOrders(ctx.tenantContext.membership.role)
    return listStorefrontNotifications(ctx.db, scope(ctx))
  }),
  readNotification: protectedProcedure
    .input(z.object({ alertId: id }).strict())
    .mutation(({ ctx, input }) => {
      assertCanOperateOrders(ctx.tenantContext.membership.role)
      return readStorefrontNotification(ctx.db, scope(ctx), input.alertId)
    }),
  /** Set only while a capped plan has used this month's orders: the website
   * then refuses new order requests, so the inbox says why. Not polled. */
  orderAllowance: protectedProcedure.input(z.void()).query(async ({ ctx }) => {
    assertCanOperateOrders(ctx.tenantContext.membership.role)
    const allowance = await readRetailOpsOrderAllowance(ctx.db, {
      tenantId: ctx.tenantContext.tenant.id,
    })
    if (!allowance?.isAtLimit) return null
    const { limit, planName, resetsAt, used } = allowance
    return { limit, planName, resetsAt, used }
  }),
  counts: protectedProcedure.query(({ ctx }) => {
    assertCanOperateOrders(ctx.tenantContext.membership.role)
    const value = scope(ctx)
    return countPendingStorefrontRequests(ctx.db, value)
  }),

  orders: protectedProcedure
    .input(
      z
        .object({
          filter: z
            .enum(["open", "confirmed", "closed", "all"])
            .default("open"),
          cursor: id.optional(),
        })
        .strict(),
    )
    .query(({ ctx, input }) => {
      assertCanOperateOrders(ctx.tenantContext.membership.role)
      return listStorefrontOrderRequests(ctx.db, { ...scope(ctx), ...input })
    }),

  order: protectedProcedure
    .input(z.object({ requestId: id }).strict())
    .query(async ({ ctx, input }) => {
      assertCanOperateOrders(ctx.tenantContext.membership.role)
      const value = scope(ctx)
      // The staff view and the lifecycle detail read independently: in parallel.
      const [result, detail] = await Promise.all([
        getStorefrontOrderRequestForStaff(ctx.db, {
          ...value,
          requestId: input.requestId,
        }),
        storefrontRequestDetail(ctx.db, value, {
          kind: "order",
          requestId: input.requestId,
        }).catch((error: unknown) => {
          if (
            error instanceof StorefrontOrderError &&
            error.code === "NOT_FOUND"
          )
            return null
          throw error
        }),
      ]).catch(mapError)
      if (!result || !detail)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Request not found.",
        })
      // The receipt's order facts are a superset of the lifecycle's; keep them.
      return {
        ...result,
        ...publicDetail(detail),
        order: result.order
          ? { ...result.order, id: result.orderId ?? "" }
          : null,
      }
    }),

  confirmOrder: protectedProcedure
    .input(
      z
        .object({
          requestId: id,
          expectedRevision: z.number().int().positive(),
          deliveryFeeMinor: z
            .number()
            .int()
            .nonnegative()
            .max(1_000_000_000)
            .optional(),
          acceptCurrentPrices: z.boolean().optional(),
          deliveryAddress: z.string().trim().min(8).max(300).optional(),
        })
        .strict(),
    )
    .mutation(async ({ ctx, input }) => {
      assertCanOperateOrders(ctx.tenantContext.membership.role)
      const value = scope(ctx)
      // The receiving account does not depend on the approval: read it alongside.
      const account = storefrontPaymentBankAccount(ctx.db, value.tenantId)
      account.catch(() => undefined)
      const confirmed = await confirmStorefrontOrderRequest(
        ctx.db,
        value,
        input,
      ).catch(mapError)
      // Approval stands even when the link can't be made (e.g. no bank details).
      const outcome = await ensureStorefrontPaymentLink(ctx.db, value, {
        orderId: confirmed.orderId,
        account,
      }).catch((error) => {
        console.error("storefront payment link failed", error)
        return {
          status: "blocked" as const,
          reason: "unavailable" as const,
          message: "The payment link couldn't be created.",
        }
      })
      return { ...confirmed, ...linkResult(outcome) }
    }),

  respondOrder: protectedProcedure
    .input(
      z
        .object({
          requestId: id,
          expectedRevision: z.number().int().positive(),
          action: z.enum(["decline", "request_information"]),
          message: z.string().trim().min(3).max(800),
          clientMessageId: clientId,
        })
        .strict(),
    )
    .mutation(async ({ ctx, input }) => {
      assertCanOperateOrders(ctx.tenantContext.membership.role)
      try {
        return await updateStorefrontOrderRequestDisposition(
          ctx.db,
          scope(ctx),
          input,
        )
      } catch (error) {
        mapError(error)
      }
    }),

  retryAlert: protectedProcedure
    .input(z.object({ alertId: id }).strict())
    .mutation(({ ctx, input }) => {
      assertCanOperateOrders(ctx.tenantContext.membership.role)
      return retryStorefrontMerchantAlert(ctx.db, {
        ...scope(ctx),
        alertId: input.alertId,
      })
    }),

  services: protectedProcedure
    .input(
      z
        .object({
          filter: z.enum(["open", "quoted", "closed", "all"]).default("open"),
          cursor: id.optional(),
        })
        .strict(),
    )
    .query(({ ctx, input }) => {
      assertServiceManager(ctx.tenantContext.membership.role)
      return listStorefrontServiceRequests(ctx.db, { ...scope(ctx), ...input })
    }),

  respondService: protectedProcedure
    .input(
      z
        .object({
          requestId: id,
          storeId: id,
          expectedRevision: z.number().int().positive(),
          action: z.enum(["decline", "request_information"]),
          message: z.string().trim().min(3).max(800),
          clientMessageId: clientId,
        })
        .strict(),
    )
    .mutation(async ({ ctx, input }) => {
      assertServiceManager(ctx.tenantContext.membership.role)
      const value = scope(ctx)
      if (!value.storeIds.includes(input.storeId))
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "No access to that Store.",
        })
      // The context lookup does not depend on the disposition write.
      const contextRead = ctx.db.storefrontServiceRequestContext.findFirst({
        where: { tenantId: value.tenantId, serviceRequestId: input.requestId },
        select: { id: true },
      })
      contextRead.catch(() => undefined)
      const result = await updateServiceRequestDisposition(ctx.db, {
        tenantId: value.tenantId,
        storeId: input.storeId,
        requestId: input.requestId,
        status: input.action === "decline" ? "declined" : "needs_information",
        response: input.message,
        expectedRevision: input.expectedRevision,
      }).catch(mapError)
      const context = await contextRead
      if (context)
        await ctx.db.storefrontRequestMessage.createMany({
          data: [
            {
              tenantId: value.tenantId,
              kind: "SERVICE",
              serviceContextId: context.id,
              author: "STAFF",
              authorUserId: value.actorUserId,
              body: input.message,
              clientMessageId: input.clientMessageId,
            },
          ],
          skipDuplicates: true,
        })
      return result
    }),

  issueServiceQuote: protectedProcedure
    .input(
      z
        .object({
          requestId: id,
          storeId: id,
          clientQuoteId: z.string().regex(/^[A-Za-z0-9:_-]{8,128}$/),
          lines: z
            .array(
              z
                .object({
                  offeringId: id,
                  quantity: z.string().regex(/^\d{1,4}(?:\.\d{1,6})?$/),
                  unitPriceMinor: z
                    .number()
                    .int()
                    .nonnegative()
                    .max(1_000_000_000),
                })
                .strict(),
            )
            .min(1)
            .max(20),
          feeMinor: z
            .number()
            .int()
            .nonnegative()
            .max(1_000_000_000)
            .optional(),
          fulfilmentType: z
            .enum(["delivery", "pickup", "unspecified"])
            .optional(),
          note: z.string().trim().max(500).optional(),
          expiresInDays: z.number().int().min(1).max(30).optional(),
        })
        .strict(),
    )
    .mutation(async ({ ctx, input }) => {
      assertServiceManager(ctx.tenantContext.membership.role)
      const value = scope(ctx)
      if (!value.storeIds.includes(input.storeId))
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "No access to that Store.",
        })
      return issueStorefrontServiceQuote(ctx.db, {
        tenantId: value.tenantId,
        storeId: input.storeId,
        actorUserId: value.actorUserId,
        requestId: input.requestId,
        clientQuoteId: input.clientQuoteId,
        lines: input.lines,
        ...(input.feeMinor !== undefined ? { feeMinor: input.feeMinor } : {}),
        ...(input.fulfilmentType
          ? { fulfilmentType: input.fulfilmentType }
          : {}),
        ...(input.note ? { note: input.note } : {}),
        ...(input.expiresInDays
          ? {
              expiresAt: new Date(
                Date.now() + input.expiresInDays * 86_400_000,
              ),
            }
          : {}),
        quoteSecret: quoteSecret(),
      }).catch(mapError)
    }),

  /** The customer accepted on WhatsApp; staff records it as themselves. */
  recordServiceQuoteAcceptance: protectedProcedure
    .input(
      z
        .object({
          requestId: id,
          clientAcceptanceId: z.string().regex(/^[A-Za-z0-9:_-]{8,128}$/),
        })
        .strict(),
    )
    .mutation(async ({ ctx, input }) => {
      assertServiceManager(ctx.tenantContext.membership.role)
      const value = scope(ctx)
      const context = await ctx.db.storefrontServiceRequestContext.findFirst({
        where: {
          tenantId: value.tenantId,
          serviceRequestId: input.requestId,
          serviceRequest: { storeId: { in: value.storeIds } },
        },
        select: { quoteAccessCiphertext: true },
      })
      const token = context?.quoteAccessCiphertext
        ? openQuoteAccess(context.quoteAccessCiphertext, quoteSecret())
        : null
      if (!token)
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            "Send the quote from this inbox first, then record the customer's acceptance.",
        })
      const accepted = await acceptServiceQuote(ctx.db, {
        acceptanceToken: token,
        actorUserId: value.actorUserId,
        clientAcceptanceId: input.clientAcceptanceId,
      }).catch(mapError)
      // The accepted quote's Order gets its bank-transfer link straight away.
      await storefrontRequestDetail(ctx.db, value, {
        kind: "service",
        requestId: input.requestId,
      }).catch(() => null)
      return accepted
    }),

  /** Lifecycle detail of a storefront service request (same shape as order()). */
  service: protectedProcedure
    .input(z.object({ requestId: id }).strict())
    .query(async ({ ctx, input }) => {
      assertServiceManager(ctx.tenantContext.membership.role)
      return publicDetail(
        await storefrontRequestDetail(ctx.db, scope(ctx), {
          kind: "service",
          requestId: input.requestId,
        }).catch(mapError),
      )
    }),

  /** New bank-transfer link (after adding bank details or when one expired). */
  createPaymentLink: protectedProcedure
    .input(lifecycleTarget)
    .mutation(async ({ ctx, input }) => {
      assertKindAccess(ctx, input.kind)
      const value = scope(ctx)
      const account = storefrontPaymentBankAccount(ctx.db, value.tenantId)
      account.catch(() => undefined)
      // Only the Order id is needed here, not the full lifecycle view.
      const record = await loadStorefrontRequestRecord(
        ctx.db,
        value,
        input,
      ).catch(mapError)
      if (!record.order)
        throw new TRPCError({
          code: "CONFLICT",
          message: "Approve the request before sending a payment link.",
        })
      const outcome = await ensureStorefrontPaymentLink(ctx.db, value, {
        orderId: record.order.id,
        account,
      }).catch(mapError)
      if (outcome.status === "blocked")
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: outcome.message,
        })
      return linkResult(outcome).paymentLink
    }),

  markReady: protectedProcedure
    .input(lifecycleTarget)
    .mutation(({ ctx, input }) => {
      assertKindAccess(ctx, input.kind)
      return markStorefrontRequestReady(ctx.db, scope(ctx), input).catch(
        mapError,
      )
    }),

  /** Completes the Order; stock is committed through the fulfillment writer. */
  complete: protectedProcedure
    .input(lifecycleTarget)
    .mutation(({ ctx, input }) => {
      assertKindAccess(ctx, input.kind)
      return completeStorefrontRequest(ctx.db, scope(ctx), input).catch(
        mapError,
      )
    }),

  /** Decline before approval, cancel after; releases the stock reservation. */
  cancel: protectedProcedure
    .input(
      lifecycleTarget
        .extend({
          reason: z.string().trim().min(3).max(500),
          clientMessageId: clientId,
        })
        .strict(),
    )
    .mutation(({ ctx, input }) => {
      assertKindAccess(ctx, input.kind)
      return cancelStorefrontRequest(ctx.db, scope(ctx), input).catch(mapError)
    }),

  /** Receipt link plus the WhatsApp draft and copy text for the current status. */
  share: protectedProcedure
    .input(lifecycleTarget)
    .query(async ({ ctx, input }) => {
      assertKindAccess(ctx, input.kind)
      const detail = await storefrontRequestDetail(
        ctx.db,
        scope(ctx),
        input,
      ).catch(mapError)
      return detail.share
    }),

  /** Staff-triggered customer email; every attempt is recorded. */
  notifyByEmail: protectedProcedure
    .input(
      lifecycleTarget
        .extend({ emailKind: z.enum(storefrontCustomerEmailKinds) })
        .strict(),
    )
    .mutation(async ({ ctx, input }) => {
      assertKindAccess(ctx, input.kind)
      const value = scope(ctx)
      const detail = await storefrontRequestDetail(ctx.db, value, input).catch(
        mapError,
      )
      const record = detail.record
      if (!record.customerEmail)
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "The customer didn't give an email address.",
        })
      const qaEmail = await evaluateQaCustomerEmail({
        recipient: record.customerEmail,
        tenantDataClassification:
          ctx.tenantContext.tenant.dataClassification === "QA" ? "QA" : "LIVE",
      })
      if (!qaEmail.allowed)
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            "QA businesses only email QA test addresses. This customer's address isn't one.",
        })
      const attempt =
        (await countStorefrontCustomerEmailSends(
          ctx.db,
          record,
          input.emailKind,
        )) + 1
      const email = storefrontCustomerEmailInput({
        emailKind: input.emailKind,
        record,
        detail,
        attempt,
      })
      if (!email)
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            "The shop's website isn't published, so there is no order page to link to.",
        })
      const result = await sendStorefrontCustomerEmail(email).catch(
        (error: unknown) => ({
          status: "failed" as const,
          provider: undefined,
          providerMessageId: undefined,
          error: error instanceof Error ? error.message : "Send failed.",
        }),
      )
      return recordStorefrontCustomerEmailSend(ctx.db, value, record, {
        emailKind: input.emailKind,
        recipient: record.customerEmail,
        status: result.status,
        provider: result.provider ?? null,
        providerMessageId: result.providerMessageId ?? null,
        error: result.error ?? null,
      })
    }),
})
