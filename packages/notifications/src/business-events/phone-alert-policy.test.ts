import { expect, test } from "bun:test"
import { businessAlertTypes } from "./business-alerts"
import {
  defaultPhoneAlertPolicy,
  parseStoredPhoneAlertPolicy,
  phoneAlertDecision,
  phoneAlertPolicyWriteSchema,
} from "./phone-alert-policy"

test("unconfigured policy is on for every type", () => {
  const policy = defaultPhoneAlertPolicy()
  expect(policy).toMatchObject({
    revision: 0,
    enabled: true,
    pushEnabled: true,
    pausedTenantIds: [],
    pushUnitCostUsd: 0,
  })
  expect(Object.keys(policy.types).sort()).toEqual(
    [...businessAlertTypes].sort(),
  )
  expect(Object.values(policy.types).every(Boolean)).toBe(true)
})

test("stored policy missing a newer type reads that type as on", () => {
  const { "request.storefront_reminder": _, ...olderTypes } =
    defaultPhoneAlertPolicy().types
  const parsed = parseStoredPhoneAlertPolicy({
    ...defaultPhoneAlertPolicy(),
    revision: 3,
    types: { ...olderTypes, "inventory.low_stock": false, retired: true },
  })
  expect(parsed?.revision).toBe(3)
  expect(parsed?.types["request.storefront_reminder"]).toBe(true)
  expect(parsed?.types["inventory.low_stock"]).toBe(false)
  expect(parseStoredPhoneAlertPolicy({ enabled: "yes" })).toBeNull()
  expect(parseStoredPhoneAlertPolicy(null)).toBeNull()
})

test("decision skips disabled, type-off and paused businesses", () => {
  const policy = defaultPhoneAlertPolicy()
  const input = { tenantId: "t1", type: "inventory.low_stock" as const }
  expect(phoneAlertDecision(policy, input)).toEqual({ record: true })
  expect(phoneAlertDecision({ ...policy, enabled: false }, input)).toEqual({
    record: false,
    reason: "policy_disabled",
  })
  expect(
    phoneAlertDecision(
      { ...policy, types: { ...policy.types, "inventory.low_stock": false } },
      input,
    ),
  ).toEqual({ record: false, reason: "type_off" })
  expect(
    phoneAlertDecision({ ...policy, pausedTenantIds: ["t1"] }, input),
  ).toEqual({ record: false, reason: "tenant_paused" })
  // Push off still records the alert in-app.
  expect(phoneAlertDecision({ ...policy, pushEnabled: false }, input)).toEqual({
    record: true,
  })
})

test("write body needs a reason, every type and a bounded paused list", () => {
  const { revision: _, ...fields } = defaultPhoneAlertPolicy()
  const body = {
    ...fields,
    commandId: crypto.randomUUID(),
    expectedRevision: 0,
    reason: "Pause noisy store",
  }
  expect(phoneAlertPolicyWriteSchema.safeParse(body).success).toBe(true)
  expect(
    phoneAlertPolicyWriteSchema.safeParse({ ...body, reason: "no" }).success,
  ).toBe(false)
  const { "inventory.low_stock": _low, ...missing } = fields.types
  expect(
    phoneAlertPolicyWriteSchema.safeParse({ ...body, types: missing }).success,
  ).toBe(false)
  expect(
    phoneAlertPolicyWriteSchema.safeParse({
      ...body,
      pausedTenantIds: Array.from({ length: 501 }, (_, i) => `t${i}`),
    }).success,
  ).toBe(false)
  expect(
    phoneAlertPolicyWriteSchema.safeParse({
      ...body,
      pausedTenantIds: ["t1", "t1"],
    }).success,
  ).toBe(false)
})
