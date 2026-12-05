import { z } from "zod"

import { DOMAIN_TERMS_VERSION } from "./domains"

const tldSchema = z.enum(["com.ng", "com"])
/** Opaque token from `domainIntent.create` (base64url, 43 chars). */
const intentTokenSchema = z
  .string()
  .trim()
  .min(16)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/)

export const domainSearchInputSchema = z
  .object({
    query: z.string().max(300),
    tld: tldSchema.default("com.ng"),
  })
  .strict()

export const createDomainIntentSchema = z
  .object({
    domain: z.string().max(300),
    source: z.enum(["new_business", "existing_business"]),
    /** Client hint only; the server re-checks before deciding the status. */
    checked: z.boolean().optional(),
  })
  .strict()

export const claimDomainIntentSchema = z
  .object({ token: intentTokenSchema })
  .strict()

export const currentDomainIntentSchema = z
  .object({ intentId: z.string().trim().min(1).max(64).optional() })
  .strict()
  .optional()

export const startDomainIntentCheckoutSchema = z
  .object({
    intentId: z.string().trim().min(1).max(64),
    termsVersion: z.literal(DOMAIN_TERMS_VERSION),
    surface: z.enum(["dashboard", "mobile"]).default("dashboard"),
  })
  .strict()

export const closeDomainIntentSchema = z
  .object({
    intentId: z.string().trim().min(1).max(64),
    action: z.enum(["cancel", "pay_later"]),
  })
  .strict()
