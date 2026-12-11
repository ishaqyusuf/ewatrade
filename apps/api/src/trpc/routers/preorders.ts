import {
  PreorderError,
  addPreorderShipmentUpdate,
  addPreorderTransferReview,
  approvePreorderBooking,
  assignPreorderTransferReview,
  cancelPreorderBooking,
  cancelPreorderItem,
  closePreorderItem,
  convertPreorderBookings,
  createPreorderItem,
  dismissPreorderTransferReview,
  getPreorderBooking,
  getPreorderConversionReview,
  getPreorderItem,
  getPreorderShippingSuggestion,
  listPreorderBookings,
  listPreorderItems,
  listPreorderShipmentUpdates,
  listPreorderTransferReviews,
  openPreorderItem,
  recordPreorderRefund,
  recordPreorderTransfer,
  setPreorderShipping,
  updatePreorderItem,
} from "@ewatrade/db/queries"
import { ruleRejectedError } from "@ewatrade/errors"
import { TRPCError } from "@trpc/server"
import {
  preorderBookingCancelSchema,
  preorderBookingRevisionSchema,
  preorderBookingSchema,
  preorderBookingsSchema,
  preorderConvertSchema,
  preorderItemCancelSchema,
  preorderItemCloseSchema,
  preorderItemCreateSchema,
  preorderItemRevisionSchema,
  preorderItemSchema,
  preorderItemUpdateSchema,
  preorderRecordRefundSchema,
  preorderRecordTransferSchema,
  preorderReviewAddSchema,
  preorderReviewAssignSchema,
  preorderReviewDismissSchema,
  preorderReviewListSchema,
  preorderSetShippingSchema,
  preorderShipmentSchema,
  preorderShipmentUpdateSchema,
  preorderShippingSuggestionSchema,
} from "../../schemas/preorders"
import { financeProcedure } from "../finance-procedure"
import { createTRPCRouter } from "../init"

const CODES = {
  INVALID: "BAD_REQUEST",
  NOT_FOUND: "NOT_FOUND",
  FORBIDDEN: "FORBIDDEN",
  CONFLICT: "CONFLICT",
  STALE: "CONFLICT",
  UNAVAILABLE: "CONFLICT",
  FULLY_BOOKED: "CONFLICT",
  DEADLINE_PASSED: "CONFLICT",
  PRICE_CHANGED: "CONFLICT",
  REPLAY_MISMATCH: "CONFLICT",
  RATE_LIMITED: "TOO_MANY_REQUESTS",
} as const

/**
 * Preorder refusals carry words the merchant can act on. A possible duplicate
 * transfer is a result (`outcome: "DUPLICATE"`), not an error. Finance and
 * Catalog errors keep the shared finance mapping.
 */
const preorderProcedure = financeProcedure.use(async ({ next }) => {
  const result = await next()
  if (result.ok) return result
  const cause = result.error.cause
  if (!(cause instanceof PreorderError)) return result
  throw new TRPCError({
    code: CODES[cause.code],
    message: cause.message,
    cause: ruleRejectedError(cause, "preorders"),
  })
})

/** Merchant preorder API on Finance Shipments (Owner/Admin, finance plan). */
export const preordersRouter = createTRPCRouter({
  shippingSuggestion: preorderProcedure
    .input(preorderShippingSuggestionSchema)
    .query(({ ctx, input }) =>
      getPreorderShippingSuggestion(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  items: preorderProcedure
    .input(preorderShipmentSchema)
    .query(({ ctx, input }) =>
      listPreorderItems(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  item: preorderProcedure
    .input(preorderItemSchema)
    .query(({ ctx, input }) =>
      getPreorderItem(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  createItem: preorderProcedure
    .input(preorderItemCreateSchema)
    .mutation(({ ctx, input }) =>
      createPreorderItem(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  updateItem: preorderProcedure
    .input(preorderItemUpdateSchema)
    .mutation(({ ctx, input }) =>
      updatePreorderItem(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  openItem: preorderProcedure
    .input(preorderItemRevisionSchema)
    .mutation(({ ctx, input }) =>
      openPreorderItem(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  closeItem: preorderProcedure
    .input(preorderItemCloseSchema)
    .mutation(({ ctx, input }) =>
      closePreorderItem(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  cancelItem: preorderProcedure
    .input(preorderItemCancelSchema)
    .mutation(({ ctx, input }) =>
      cancelPreorderItem(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  setShipping: preorderProcedure
    .input(preorderSetShippingSchema)
    .mutation(({ ctx, input }) =>
      setPreorderShipping(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  bookings: preorderProcedure
    .input(preorderBookingsSchema)
    .query(({ ctx, input }) =>
      listPreorderBookings(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  booking: preorderProcedure
    .input(preorderBookingSchema)
    .query(({ ctx, input }) =>
      getPreorderBooking(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  approveBooking: preorderProcedure
    .input(preorderBookingRevisionSchema)
    .mutation(({ ctx, input }) =>
      approvePreorderBooking(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  cancelBooking: preorderProcedure
    .input(preorderBookingCancelSchema)
    .mutation(({ ctx, input }) =>
      cancelPreorderBooking(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  recordTransfer: preorderProcedure
    .input(preorderRecordTransferSchema)
    .mutation(({ ctx, input }) =>
      recordPreorderTransfer(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  recordRefund: preorderProcedure
    .input(preorderRecordRefundSchema)
    .mutation(({ ctx, input }) =>
      recordPreorderRefund(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  reviews: preorderProcedure
    .input(preorderReviewListSchema)
    .query(({ ctx, input }) =>
      listPreorderTransferReviews(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  addReview: preorderProcedure
    .input(preorderReviewAddSchema)
    .mutation(({ ctx, input }) =>
      addPreorderTransferReview(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  assignReview: preorderProcedure
    .input(preorderReviewAssignSchema)
    .mutation(({ ctx, input }) =>
      assignPreorderTransferReview(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  dismissReview: preorderProcedure
    .input(preorderReviewDismissSchema)
    .mutation(({ ctx, input }) =>
      dismissPreorderTransferReview(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  conversionReview: preorderProcedure
    .input(preorderItemSchema)
    .query(({ ctx, input }) =>
      getPreorderConversionReview(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  convertBookings: preorderProcedure
    .input(preorderConvertSchema)
    .mutation(({ ctx, input }) =>
      convertPreorderBookings(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  addShipmentUpdate: preorderProcedure
    .input(preorderShipmentUpdateSchema)
    .mutation(({ ctx, input }) =>
      addPreorderShipmentUpdate(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  shipmentUpdates: preorderProcedure
    .input(preorderShipmentSchema)
    .query(({ ctx, input }) =>
      listPreorderShipmentUpdates(ctx.db, { ...input, ...ctx.financeActor }),
    ),
})
