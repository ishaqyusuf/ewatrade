import {
  CONNECTED_BANKING_SETUP_STEPS,
  NOT_ELIGIBLE_REASON_MAX,
  connectedBankingCredentialsSchema,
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
