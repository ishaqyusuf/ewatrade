import { z } from "zod"
import { type BusinessAlertType, businessAlertTypes } from "./business-alerts"

/**
 * Platform switch for phone alerts, edited from Oversight. A stored policy is
 * the only switch (no env flags); when nothing is stored, everything is on.
 */
export const phoneAlertPolicyKey = "phone-alerts.policy"
export const PHONE_ALERT_MAX_PAUSED_TENANTS = 500

const tenantId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)

const typesSchema = z
  .object(
    Object.fromEntries(
      businessAlertTypes.map((type) => [type, z.boolean()]),
    ) as Record<BusinessAlertType, z.ZodBoolean>,
  )
  .strict()

const policyFields = {
  enabled: z.boolean(),
  pushEnabled: z.boolean(),
  types: typesSchema,
  pausedTenantIds: z
    .array(tenantId)
    .max(PHONE_ALERT_MAX_PAUSED_TENANTS)
    .refine((ids) => new Set(ids).size === ids.length, "Duplicate business"),
  pushUnitCostUsd: z.number().finite().min(0).max(1),
}

export const phoneAlertPolicySchema = z
  .object({ revision: z.number().int().min(0), ...policyFields })
  .strict()
export type PhoneAlertPolicy = z.infer<typeof phoneAlertPolicySchema>

export const phoneAlertPolicyWriteSchema = z
  .object({
    commandId: z.string().uuid(),
    expectedRevision: z.number().int().min(0),
    reason: z.string().trim().min(3).max(500),
    ...policyFields,
  })
  .strict()
export type PhoneAlertPolicyWrite = z.infer<typeof phoneAlertPolicyWriteSchema>

export function defaultPhoneAlertPolicy(): PhoneAlertPolicy {
  return {
    revision: 0,
    enabled: true,
    pushEnabled: true,
    types: Object.fromEntries(
      businessAlertTypes.map((type) => [type, true]),
    ) as Record<BusinessAlertType, boolean>,
    pausedTenantIds: [],
    pushUnitCostUsd: 0,
  }
}

/**
 * Stored types written before a new alert type existed are read with that
 * type on, so adding a type never silences it.
 */
export function parseStoredPhoneAlertPolicy(
  value: unknown,
): PhoneAlertPolicy | null {
  if (!value || typeof value !== "object") return null
  const raw = value as { types?: unknown }
  const knownTypes =
    raw.types && typeof raw.types === "object"
      ? Object.fromEntries(
          Object.entries(raw.types).filter(([type]) =>
            (businessAlertTypes as readonly string[]).includes(type),
          ),
        )
      : raw.types
  const parsed = phoneAlertPolicySchema.safeParse({
    ...value,
    types:
      knownTypes && typeof knownTypes === "object"
        ? { ...defaultPhoneAlertPolicy().types, ...knownTypes }
        : knownTypes,
  })
  return parsed.success ? parsed.data : null
}

export type PhoneAlertDecision =
  | { record: true }
  | { record: false; reason: "policy_disabled" | "type_off" | "tenant_paused" }

/** Whether an alert of `type` for `tenantId` may be recorded at all. */
export function phoneAlertDecision(
  policy: PhoneAlertPolicy,
  input: { tenantId: string; type: BusinessAlertType },
): PhoneAlertDecision {
  if (!policy.enabled) return { record: false, reason: "policy_disabled" }
  if (policy.types[input.type] === false)
    return { record: false, reason: "type_off" }
  if (policy.pausedTenantIds.includes(input.tenantId))
    return { record: false, reason: "tenant_paused" }
  return { record: true }
}
