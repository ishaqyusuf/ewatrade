import {
  EXACT_QUANTITY_MAX_SCALE,
  parseExactDecimal,
} from "@ewatrade/utils/exact-decimal"
import { z } from "zod"

const commercialOrderPaymentInputSchema = z
  .object({
    amountMinor: z.number().int().positive().max(100_000_000),
    moneyAccountId: z.string().trim().min(1).max(128).optional(),
    clientPaymentId: z.string().trim().min(8).max(160),
    method: z.enum(["bank_transfer", "card", "cash", "other", "pos"]),
    note: z.string().trim().max(500).optional(),
    reference: z.string().trim().max(160).optional(),
  })
  .strict()

export const exactOrderQuantitySchema = z
  .string()
  .trim()
  .superRefine((value, ctx) => {
    try {
      parseExactDecimal(value, {
        allowZero: false,
        maxScale: EXACT_QUANTITY_MAX_SCALE,
      })
    } catch (error) {
      ctx.addIssue({
        code: "custom",
        message:
          error instanceof Error ? error.message : "Invalid exact quantity.",
      })
    }
  })
  .transform((value) =>
    parseExactDecimal(value, {
      allowZero: false,
      maxScale: EXACT_QUANTITY_MAX_SCALE,
    }),
  )

const commercialOrderCatalogLineSchema = z
  .object({
    approvedQuotePriceMinor: z
      .number()
      .int()
      .nonnegative()
      .max(100_000_000)
      .optional(),
    expectedBalanceRevision: z.number().int().nonnegative().optional(),
    enteredTotalMinor: z.number().int().positive().max(100_000_000).optional(),
    note: z.string().trim().max(2_000).optional(),
    expectedConfigurationVersionId: z.string().trim().min(1).optional(),
    expectedFixedPriceMinor: z
      .number()
      .int()
      .nonnegative()
      .max(100_000_000)
      .optional(),
    offeringId: z.string().trim().min(1),
    quantity: exactOrderQuantitySchema,
  })
  .strict()

/** Catalog-free line: a typed amount with an optional description. */
export const commercialOrderCustomLineSchema = z
  .object({
    amountMinor: z.number().int().positive().max(100_000_000),
    custom: z.enum(["quick_sale", "additional_cost"]),
    description: z.string().trim().max(200).optional(),
  })
  .strict()

export const commercialOrderCreateSchema = z
  .object({
    clientOrderId: z.string().trim().min(8).max(160),
    customerId: z.string().trim().min(1).max(128).optional(),
    customerMode: z.enum(["contact_only", "create"]).optional(),
    customerEmail: z.string().trim().email().max(320).optional(),
    customerName: z.string().trim().min(1).max(160).optional(),
    customerPhone: z.string().trim().min(3).max(40).optional(),
    discountMinor: z.number().int().nonnegative().max(100_000_000).optional(),
    deliveryDueAt: z.coerce.date().optional(),
    fulfillNow: z.boolean().optional(),
    initialPayment: commercialOrderPaymentInputSchema.optional(),
    lines: z
      .array(
        z.union([
          commercialOrderCatalogLineSchema,
          commercialOrderCustomLineSchema,
        ]),
      )
      .min(1)
      .max(100),
    notes: z.string().trim().max(2_000).optional(),
    returnables: z
      .array(
        z
          .object({
            catalogItemId: z.string().trim().min(1).max(128),
            quantity: z.number().int().min(1).max(100_000),
          })
          .strict(),
      )
      .max(10)
      .optional(),
    schemaVersion: z.literal(1),
    storeId: z.string().trim().min(1).optional(),
    taxMinor: z.number().int().nonnegative().max(100_000_000).optional(),
  })
  .strict()

export const commercialOrderGetSchema = z
  .object({
    orderId: z.string().trim().min(1).optional(),
    orderNumber: z.string().trim().min(1).max(160).optional(),
  })
  .strict()
  .refine(
    (input) => Boolean(input.orderId) !== Boolean(input.orderNumber),
    "Choose an order id or number.",
  )

export const commercialOrderListSchema = z
  .object({
    mine: z.boolean().optional(),
    limit: z.number().int().min(1).max(100).optional(),
    storeId: z.string().trim().min(1).optional(),
  })
  .strict()

export const commercialOrderStatusSchema = z.enum([
  "DRAFT",
  "PENDING",
  "CONFIRMED",
  "FULFILLING",
  "READY_FOR_PICKUP",
  "OUT_FOR_DELIVERY",
  "COMPLETED",
  "CANCELLED",
  "REFUNDED",
])

export const commercialOrderOperationalSummarySchema = z
  .object({
    storeId: z.string().trim().min(1),
    customerId: z.string().trim().min(1).max(128).optional(),
    createdAfter: z.coerce.date().optional(),
    createdBefore: z.coerce.date().optional(),
    statuses: z.array(commercialOrderStatusSchema).min(1).max(9).optional(),
  })
  .strict()
  .refine(
    (input) =>
      !input.createdAfter ||
      !input.createdBefore ||
      input.createdAfter < input.createdBefore,
    "End must follow start",
  )

/** Without a date range: all-time totals. With one: paid/outstanding too. */
export const commercialOrderReportSummarySchema = z
  .object({
    createdAfter: z.coerce.date().optional(),
    createdBefore: z.coerce.date().optional(),
    /** Only the caller's own orders (a sales rep's "Your sales"). */
    mine: z.boolean().optional(),
    statuses: z.array(commercialOrderStatusSchema).max(9).optional(),
    storeId: z.string().trim().min(1).optional(),
  })
  .strict()

/** Sales by day and top sellers; `to` is exclusive and the window is at most 366 days. */
export const commercialOrderSalesReportSchema = z
  .object({
    from: z.coerce.date(),
    storeId: z.string().trim().min(1).optional(),
    to: z.coerce.date(),
  })
  .strict()
  .refine((value) => value.from < value.to, {
    message: "Report start must be before report end.",
    path: ["to"],
  })
  .refine(
    (value) => value.to.getTime() - value.from.getTime() <= 366 * 86_400_000,
    { message: "Choose 366 days or fewer.", path: ["from"] },
  )

export const commercialOrderPaymentStatusSchema = z.enum([
  "PENDING",
  "PARTIALLY_PAID",
  "AUTHORIZED",
  "PAID",
  "FAILED",
  "REFUNDED",
])

/** Exact Orders totals for the list's scope, dates and search. */
export const commercialOrderListTotalsSchema = z
  .object({
    mine: z.boolean().optional(),
    createdAfter: z.coerce.date().optional(),
    createdBefore: z.coerce.date().optional(),
    paymentStatuses: z
      .array(commercialOrderPaymentStatusSchema)
      .max(6)
      .optional(),
    query: z.string().trim().max(160).optional(),
    queryMode: z.enum(["all", "customer"]).default("all"),
    statuses: z.array(commercialOrderStatusSchema).max(9).optional(),
    storeId: z.string().trim().min(1).optional(),
  })
  .strict()
  .refine(
    (input) =>
      !input.createdAfter ||
      !input.createdBefore ||
      input.createdAfter < input.createdBefore,
    { message: "End must follow start", path: ["createdBefore"] },
  )

export const commercialOrderListPageSchema = z
  .object({
    mine: z.boolean().optional(),
    createdAfter: z.coerce.date().optional(),
    createdBefore: z.coerce.date().optional(),
    cursor: z.string().trim().min(1).optional(),
    direction: z.enum(["forward", "backward"]).optional(),
    limit: z.number().int().min(1).max(50).default(20),
    query: z.string().trim().max(160).optional(),
    queryMode: z.enum(["all", "customer"]).default("all"),
    /** Only orders with money still due, the same rule as Home's unpaid count. */
    owing: z.boolean().optional(),
    sort: z
      .object({
        field: z.enum(["orderNumber", "status", "createdAt", "total"]),
        direction: z.enum(["asc", "desc"]),
      })
      .strict()
      .optional(),
    paymentStatuses: z
      .array(commercialOrderPaymentStatusSchema)
      .max(6)
      .optional(),
    statuses: z.array(commercialOrderStatusSchema).max(9).optional(),
    storeId: z.string().trim().min(1).optional(),
  })
  .strict()
  .refine(
    (input) =>
      !input.createdAfter ||
      !input.createdBefore ||
      input.createdAfter < input.createdBefore,
    { message: "End must follow start", path: ["createdBefore"] },
  )

export const commercialOrderFulfillLineSchema = z
  .object({
    clientOperationId: z.string().trim().min(8).max(160),
    orderLineId: z.string().trim().min(1),
    reason: z.string().trim().min(1).max(500).optional(),
    schemaVersion: z.literal(1),
  })
  .strict()

export const commercialOrderFulfillChargeOnlyServiceLineSchema = z
  .object({
    clientOperationId: z.string().trim().min(8).max(160),
    orderLineId: z.string().trim().min(1).max(128),
    reason: z.string().trim().min(1).max(500),
    schemaVersion: z.literal(1),
  })
  .strict()

export const commercialOrderAuthorizeChargeOnlyServiceLineSchema = z
  .object({
    clientOperationId: z.string().trim().min(8).max(160),
    orderLineId: z.string().trim().min(1).max(128),
    reason: z.string().trim().min(1).max(500),
    schemaVersion: z.literal(1),
  })
  .strict()

export const commercialOrderFulfillProductsSchema = z
  .object({
    clientOperationId: z.string().trim().min(8).max(160),
    orderId: z.string().trim().min(1),
    reason: z.string().trim().min(1).max(500).optional(),
    schemaVersion: z.literal(1),
  })
  .strict()

export const commercialOrderReturnLineSchema = z
  .object({
    clientReturnId: z.string().trim().min(8).max(160),
    destinationBalanceSourceId: z.string().trim().min(1).optional(),
    disposition: z.enum(["damaged", "no_restock", "quarantine", "restock"]),
    orderLineId: z.string().trim().min(1),
    quantity: exactOrderQuantitySchema,
    reason: z.string().trim().min(1).max(500),
    schemaVersion: z.literal(1),
  })
  .strict()

export const commercialOrderPaymentSchema = z
  .object({
    ...commercialOrderPaymentInputSchema.shape,
    orderId: z.string().trim().min(1),
    storeId: z.string().trim().min(1).optional(),
    type: z.enum(["payment", "refund"]).optional(),
  })
  .strict()

export const commercialOrderReminderSettingsUpdateSchema = z
  .object({
    dayBeforeEnabled: z.boolean(),
    enabled: z.boolean(),
    sameDayEnabled: z.boolean(),
    storeId: z.string().trim().min(1).optional(),
  })
  .strict()

export const commercialOrderReminderSettingsGetSchema = z
  .object({ storeId: z.string().trim().min(1).optional() })
  .strict()

const paymentWindowFields = {
  methods: z
    .array(z.enum(["bank_transfer", "card", "cash", "other", "pos"]))
    .min(1)
    .max(5)
    .optional(),
  query: z.string().trim().max(160).optional(),
  recordedAfter: z.coerce.date().optional(),
  recordedBefore: z.coerce.date().optional(),
  storeId: z.string().trim().min(1).optional(),
}

function paymentWindowInOrder(input: {
  recordedAfter?: Date
  recordedBefore?: Date
}) {
  return (
    !input.recordedAfter ||
    !input.recordedBefore ||
    input.recordedAfter < input.recordedBefore
  )
}

export const commercialOrderPaymentsListPageSchema = z
  .object({
    ...paymentWindowFields,
    cursor: z.string().trim().min(1).optional(),
    direction: z.enum(["forward", "backward"]).optional(),
    limit: z.number().int().min(1).max(50).default(20),
  })
  .strict()
  .refine(paymentWindowInOrder, {
    message: "End must follow start",
    path: ["recordedBefore"],
  })

/** Exact received totals by currency and method for a dated window. */
export const commercialOrderPaymentTotalsSchema = z
  .object(paymentWindowFields)
  .strict()
  .refine(paymentWindowInOrder, {
    message: "End must follow start",
    path: ["recordedBefore"],
  })
