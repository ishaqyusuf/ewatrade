import { preorderPlanInputSchema } from "@ewatrade/storefront-contracts/preorders"
import { z } from "zod"

const id = z.string().trim().min(1).max(128)
const commandId = z.string().regex(/^[A-Za-z0-9:_-]{8,100}$/)
const minor = z.string().regex(/^\d{1,15}$/)
const positiveMinor = z.string().regex(/^[1-9]\d{0,14}$/)
const units = z.number().int().min(1).max(1_000_000)
const revision = z.number().int().min(0).max(2_147_483_646)
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const percent = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d{1,2})?$/)

const markup = {
  markupKind: z.enum(["PERCENT", "AMOUNT"]),
  /** Percent (≤2 dp) or kobo per unit. */
  markupValue: z.string().trim().max(20),
  fxBufferPercent: percent,
}

export const preorderShippingSuggestionSchema = z
  .object({
    bookId: id,
    shipmentId: id,
    shipmentLineId: id,
    minUnits: units.nullish(),
    maxUnits: units.nullish(),
    plannedUnits: units.nullish(),
    ...markup,
  })
  .strict()

const itemConfig = {
  minUnits: units.nullish(),
  maxUnits: units.nullish(),
  commitDeadline: z.coerce.date(),
  paymentMode: z.enum(["PAY_TO_BOOK", "VERIFY_THEN_PAY"]),
  holdHours: z.number().int().min(1).max(168).optional(),
  lowPlacesThreshold: units.nullish(),
  graceDays: z.number().int().min(0).max(60).optional(),
  unitPriceMinor: positiveMinor,
  shippingMode: z.enum(["FIXED", "LATER"]),
  unitShippingMinor: minor.nullish(),
  shippingDueDate: date.nullish(),
  shippingCalculator: z
    .object({
      basis: z.enum(["MIN", "MAX", "PLANNED"]),
      plannedUnits: units.nullish(),
      ...markup,
    })
    .strict()
    .nullish(),
  termsText: z.string().trim().min(1).max(4000),
  bankAccountId: id.nullish(),
  plan: preorderPlanInputSchema,
}

export const preorderItemCreateSchema = z
  .object({
    bookId: id,
    shipmentId: id,
    shipmentLineId: id,
    offeringId: id,
    ...itemConfig,
  })
  .strict()

export const preorderItemUpdateSchema = z
  .object({ itemId: id, expectedRevision: revision, ...itemConfig })
  .strict()

export const preorderItemRevisionSchema = z
  .object({ itemId: id, expectedRevision: revision })
  .strict()

export const preorderItemCloseSchema = preorderItemRevisionSchema
  .extend({ reason: z.string().trim().max(400).optional() })
  .strict()

export const preorderItemCancelSchema = preorderItemRevisionSchema
  .extend({ reason: z.string().trim().min(1).max(400) })
  .strict()

export const preorderSetShippingSchema = preorderItemRevisionSchema
  .extend({ unitShippingMinor: positiveMinor, dueDate: date })
  .strict()

export const preorderItemSchema = z.object({ itemId: id }).strict()

export const preorderShipmentSchema = z.object({ shipmentId: id }).strict()

const bookingStatus = z.enum([
  "HELD",
  "AWAITING_APPROVAL",
  "AWAITING_PAYMENT",
  "ACTIVE",
  "EXPIRED",
  "CANCELLED",
  "CONVERTED",
  "REFUND_PENDING",
  "REFUNDED",
])

export const preorderBookingsSchema = z
  .object({
    itemId: id,
    status: z.array(bookingStatus).max(9).optional(),
    overdueOnly: z.boolean().optional(),
    cursor: id.optional(),
    limit: z.number().int().min(1).max(200).default(50),
  })
  .strict()

export const preorderBookingSchema = z.object({ bookingId: id }).strict()

export const preorderBookingRevisionSchema = z
  .object({ bookingId: id, expectedRevision: revision })
  .strict()

export const preorderBookingCancelSchema = preorderBookingRevisionSchema
  .extend({ reason: z.string().trim().min(1).max(400) })
  .strict()

export const preorderRecordTransferSchema = z
  .object({
    bookingId: id,
    clientCommandId: commandId,
    amountMinor: positiveMinor,
    receivedAt: z.coerce.date(),
    moneyAccountId: id,
    reference: z.string().trim().max(160).nullish(),
    confirmDuplicate: z.boolean().optional(),
  })
  .strict()

export const preorderReviewAddSchema = z
  .object({
    storeId: id,
    clientCommandId: commandId,
    itemId: id.nullish(),
    amountMinor: positiveMinor,
    receivedAt: z.coerce.date(),
    payerName: z.string().trim().max(160).nullish(),
    reference: z.string().trim().max(160).nullish(),
    note: z.string().trim().max(400).nullish(),
  })
  .strict()

export const preorderReviewListSchema = z
  .object({
    storeId: id.optional(),
    itemId: id.optional(),
    status: z
      .array(z.enum(["OPEN", "ASSIGNED", "DISMISSED"]))
      .max(3)
      .optional(),
  })
  .strict()

export const preorderReviewAssignSchema = z
  .object({
    reviewId: id,
    bookingId: id,
    moneyAccountId: id,
    clientCommandId: commandId,
    confirmDuplicate: z.boolean().optional(),
  })
  .strict()

export const preorderReviewDismissSchema = z
  .object({ reviewId: id, note: z.string().trim().min(1).max(400) })
  .strict()

export const preorderRecordRefundSchema = z
  .object({
    bookingId: id,
    clientCommandId: commandId,
    moneyAccountId: id,
    method: z.enum(["BANK_TRANSFER", "CASH", "OTHER"]).optional(),
    reference: z.string().trim().max(160).nullish(),
    effectiveAt: z.coerce.date(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict()

export const preorderShipmentUpdateSchema = z
  .object({
    bookId: id,
    shipmentId: id,
    stage: z.enum(["IN_PRODUCTION", "SHIPPED", "ARRIVED"]),
    estimatedArrivalAt: z.coerce.date().nullish(),
    note: z.string().trim().max(400).nullish(),
  })
  .strict()

export const preorderConvertSchema = z
  .object({ itemId: id, bookingIds: z.array(id).min(1).max(200).optional() })
  .strict()
