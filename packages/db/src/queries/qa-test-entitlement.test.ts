import { describe, expect, test } from "bun:test"
import {
  assertQaTestEntitlementExpiry,
  assertQaTestEntitlementTarget,
  qaTestSubscriptionId,
} from "./qa-test-entitlement"
import { isLapsedQaTestPlan } from "./retail-ops-subscriptions"

const preview = { APP_ENV: "preview" }
const tenant = {
  id: "tenant-qa",
  isActive: true,
  dataClassification: "QA",
  qaSourceDomain: "sample.qa.test",
  qaPurgeStartedAt: null,
  storeSubscriptionPurchases: [],
  subscription: null,
}

function message(run: () => unknown) {
  try {
    run()
  } catch (error) {
    return (error as Error).message
  }
  return null
}

describe("QA test entitlement target", () => {
  test("an active QA business without billing can receive a test plan", () => {
    expect(
      assertQaTestEntitlementTarget({ action: "grant", env: preview, tenant }),
    ).toEqual({
      subscriptionId: "qa-test:tenant-qa",
      tenantId: "tenant-qa",
    })
  })

  test("only its own test grant can be renewed or revoked", () => {
    const granted = {
      ...tenant,
      subscription: {
        billingSubscriptionId: qaTestSubscriptionId(tenant.id),
        provider: "MANUAL",
      },
    }
    for (const action of ["grant", "revoke"] as const)
      expect(
        assertQaTestEntitlementTarget({ action, env: preview, tenant: granted })
          .tenantId,
      ).toBe(tenant.id)
    expect(
      message(() =>
        assertQaTestEntitlementTarget({
          action: "revoke",
          env: preview,
          tenant,
        }),
      ),
    ).toContain("no test plan")
  })

  test.each([
    ["live business", { dataClassification: "LIVE" }],
    ["unmarked QA business", { qaSourceDomain: null }],
    ["inactive business", { isActive: false }],
    ["business being purged", { qaPurgeStartedAt: new Date() }],
    ["store purchase", { storeSubscriptionPurchases: [{ id: "purchase" }] }],
    [
      "real billing record",
      {
        subscription: { billingSubscriptionId: "sub_live", provider: "STRIPE" },
      },
    ],
    [
      "another manual grant",
      {
        subscription: {
          billingSubscriptionId: "play-review:tenant-qa",
          provider: "MANUAL",
        },
      },
    ],
  ])("refuses a %s", (_label, change) => {
    expect(
      message(() =>
        assertQaTestEntitlementTarget({
          action: "grant",
          env: preview,
          tenant: { ...tenant, ...change },
        }),
      ),
    ).not.toBeNull()
  })

  test("Production and unknown environments never grant", () => {
    for (const env of [
      { APP_ENV: "production" },
      { VERCEL_ENV: "production", APP_ENV: "preview" },
      { APP_ENV: "staging" },
    ])
      expect(
        message(() =>
          assertQaTestEntitlementTarget({ action: "grant", env, tenant }),
        ),
      ).toContain("Development and Preview")
  })
})

test("test plans are short-lived", () => {
  const now = new Date("2026-11-30T00:00:00Z")
  const at = (ms: number) => new Date(now.getTime() + ms)
  expect(() =>
    assertQaTestEntitlementExpiry(at(7 * 86_400_000), now),
  ).not.toThrow()
  expect(() => assertQaTestEntitlementExpiry(at(30 * 60_000), now)).toThrow()
  expect(() =>
    assertQaTestEntitlementExpiry(at(31 * 86_400_000), now),
  ).toThrow()
})

test("an expired or removed test plan falls back to the business's own plan", () => {
  const now = new Date("2026-11-30T00:00:00Z")
  const row = {
    billingSubscriptionId: "qa-test:tenant-qa",
    currentPeriodEndsAt: new Date("2026-12-01T00:00:00Z"),
    provider: "MANUAL",
    status: "ACTIVE",
  }
  expect(isLapsedQaTestPlan(row, now)).toBe(false)
  expect(
    isLapsedQaTestPlan({ ...row, currentPeriodEndsAt: new Date(0) }, now),
  ).toBe(true)
  expect(isLapsedQaTestPlan({ ...row, status: "CANCELLED" }, now)).toBe(true)
  // Real and Play-review billing rows are never treated as lapsed QA plans.
  expect(
    isLapsedQaTestPlan(
      {
        ...row,
        billingSubscriptionId: "play-review:x",
        currentPeriodEndsAt: new Date(0),
      },
      now,
    ),
  ).toBe(false)
  expect(
    isLapsedQaTestPlan(
      { ...row, provider: "STRIPE", status: "CANCELLED" },
      now,
    ),
  ).toBe(false)
})
