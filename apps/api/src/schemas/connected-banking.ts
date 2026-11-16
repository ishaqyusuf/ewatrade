import { assistantPayoutDraftIdSchema } from "@ewatrade/assistant/channels/payout-draft-links"
import {
  CONNECTED_BANKING_SETUP_STEPS,
  NOT_ELIGIBLE_REASON_MAX,
  connectedBankingCredentialsSchema,
  connectedPayoutFinanceRequestSchema,
} from "@ewatrade/db/connected-banking"
import { z } from "zod"
import { CONNECTED_BANKING_ACTIVITY_CURSOR_MAX } from "../banking/connected-banking-activity"

const id = z.string().trim().min(1).max(128)
export const connectedBankingProviderSchema = z.enum(["KUDA", "MONNIFY"])
export const connectedBankingEnvironmentSchema = z.enum(["TEST", "LIVE"])

const allSetupSteps = [
  ...new Set(Object.values(CONNECTED_BANKING_SETUP_STEPS).flat()),
] as [string, ...string[]]

export const connectedBankingConnectionsSchema = z
  .object({ includeDisconnected: z.boolean().default(false) })
  .strict()
  .default({ includeDisconnected: false })

export const connectedBankingSaveSetupStepSchema = z
  .object({
    provider: connectedBankingProviderSchema,
    step: z.enum(allSetupSteps),
    completed: z.boolean(),
  })
  .strict()
  .refine(
    (input) =>
      (
        CONNECTED_BANKING_SETUP_STEPS[input.provider] as readonly string[]
      ).includes(input.step),
    {
      message: "This step is not part of the provider checklist.",
      path: ["step"],
    },
  )

export const connectedBankingMarkNotEligibleSchema = z
  .object({
    provider: connectedBankingProviderSchema,
    reason: z.string().trim().min(1).max(NOT_ELIGIBLE_REASON_MAX),
  })
  .strict()

export const connectedBankingProviderInputSchema = z
  .object({ provider: connectedBankingProviderSchema })
  .strict()

/** Credentials are accepted only here and never echoed, logged or stored in clear. */
export const connectedBankingConnectSchema = z
  .object({
    provider: connectedBankingProviderSchema,
    environment: connectedBankingEnvironmentSchema,
    credentials: connectedBankingCredentialsSchema,
  })
  .strict()
  .refine((input) => input.credentials.provider === input.provider, {
    message: "These credentials are for another provider.",
    path: ["credentials", "provider"],
  })

export const connectedBankingReplaceSchema = z
  .object({
    connectionId: id,
    provider: connectedBankingProviderSchema,
    environment: connectedBankingEnvironmentSchema,
    credentials: connectedBankingCredentialsSchema,
  })
  .strict()
  .refine((input) => input.credentials.provider === input.provider, {
    message: "These credentials are for another provider.",
    path: ["credentials", "provider"],
  })

export const connectedBankingConnectionIdSchema = z
  .object({ connectionId: id })
  .strict()

export const connectedBankingTransactionsSchema =
  connectedBankingConnectionIdSchema
    .extend({
      connectionVersion: z.number().int().positive().max(2_147_483_647),
      cursor: z
        .string()
        .min(1)
        .max(CONNECTED_BANKING_ACTIVITY_CURSOR_MAX)
        .optional(),
    })
    .strict()

export const connectedBankingVersionSchema =
  connectedBankingTransactionsSchema.omit({
    cursor: true,
  })

export const connectedBankingFinanceLinkSchema =
  connectedBankingVersionSchema.extend({
    bankAccountId: id.nullable(),
    expectedRevision: z.number().int().positive().max(2_147_483_647).nullable(),
  })
export const connectedBankingFinanceSourcesSchema = z
  .object({ bookId: id })
  .strict()
export const connectedBankingStatementEntrySchema =
  connectedBankingVersionSchema.extend({
    entryId: id,
  })

export const connectedBankingStatementAnnotationSchema =
  connectedBankingStatementEntrySchema.extend({
    purpose: z.string().trim().max(200).nullable(),
    reviewed: z.boolean(),
    expectedUpdatedAt: z.date().nullable(),
  })

export const connectedBankingStatementMatchSchema =
  connectedBankingStatementEntrySchema.extend({
    paymentId: id,
    expectedLinkRevision: z.number().int().positive().max(2_147_483_647),
  })

export const connectedBankingStatementCandidatesSchema =
  connectedBankingStatementEntrySchema.extend({ cursor: id.optional() })

const kobo = z.string().regex(/^[1-9]\d{0,17}$/)
const operationId = z.string().uuid()
export const assistantPayoutDraftLocatorSchema = z
  .object({ draftId: assistantPayoutDraftIdSchema })
  .strict()

export const connectedPayoutPrepareSchema =
  connectedBankingVersionSchema.extend({
    clientIntentId: operationId,
    assistantDraftId: assistantPayoutDraftIdSchema.optional(),
    bankCode: z.string().trim().min(1).max(16),
    accountNumber: z.string().regex(/^\d{10}$/),
    amountMinor: kobo,
    narration: z.string().trim().min(1).max(96).optional(),
    finance: connectedPayoutFinanceRequestSchema.optional(),
  })

export const connectedPayoutIdSchema = z.object({ payoutId: id }).strict()
export const connectedPayoutReadSchema = connectedPayoutIdSchema.extend({
  connectionId: id.optional(),
})

export const connectedPayoutApproveSchema = connectedPayoutIdSchema.extend({
  reviewDigest: z.string().regex(/^[a-f0-9]{64}$/),
})
export const connectedPayoutProviderAuthorizationSchema =
  connectedPayoutApproveSchema.extend({
    authorizationCode: z.string().regex(/^\d{6}$/),
  })
export const connectedPayoutControlSchema =
  connectedBankingVersionSchema.extend({
    stopped: z.boolean(),
  })

export const connectedFinanceReviewSchema = z
  .object({
    cursor: z
      .object({
        createdAt: z.date(),
        kind: z.enum(["PAYOUT", "COLLECTION"]),
        id,
      })
      .strict()
      .optional(),
  })
  .strict()

export const connectedOrderPaymentStartSchema = z
  .object({
    storeId: id,
    orderId: id,
    connectionId: id,
    connectionVersion: z.number().int().positive().max(2_147_483_647),
    operationId,
    amountMinor: kobo,
    providerReference: z.string().trim().min(1).max(100).optional(),
  })
  .strict()

export const connectedOrderPaymentIdSchema = z
  .object({ storeId: id, attemptId: id })
  .strict()

export const connectedOrderPaymentStatusSchema = z.union([
  connectedOrderPaymentIdSchema,
  z.object({ storeId: id, orderId: id }).strict(),
])
