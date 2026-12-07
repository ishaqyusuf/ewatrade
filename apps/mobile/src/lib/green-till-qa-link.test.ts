import { describe, expect, test } from "bun:test"
import { resolveGreenTillQaPath } from "./green-till-qa-link"

describe("Green Till native QA links", () => {
  test("opens named order details only in development", () => {
    expect(resolveGreenTillQaPath("ewatrade-dev://order/order_1", true)).toBe(
      "/order/order_1",
    )
    expect(
      resolveGreenTillQaPath("ewatrade-dev://order/order_1", false),
    ).toBeNull()
    expect(
      resolveGreenTillQaPath("ewatrade-dev://order/order_1/other", true),
    ).toBeNull()
  })
  test("opens receipt settings only in development", () => {
    expect(
      resolveGreenTillQaPath("ewatrade-dev://receipt-settings-modal", true),
    ).toBe("/receipt-settings-modal")
    expect(
      resolveGreenTillQaPath("ewatrade-dev://receipt-settings-modal", false),
    ).toBeNull()
  })
  test("opens Orders only in development", () => {
    expect(resolveGreenTillQaPath("ewatrade-dev://orders", true)).toBe(
      "/orders",
    )
    expect(resolveGreenTillQaPath("ewatrade-dev://orders", false)).toBeNull()
  })
  test("opens a named Catalog record only in development", () => {
    expect(
      resolveGreenTillQaPath("ewatrade-dev://catalog-item/item_1", true),
    ).toBe("/catalog-item/item_1")
    expect(
      resolveGreenTillQaPath("ewatrade-dev://catalog-item/item_1", false),
    ).toBeNull()
    expect(
      resolveGreenTillQaPath("ewatrade-dev://catalog-item/item_1/other", true),
    ).toBeNull()
    expect(
      resolveGreenTillQaPath("ewatrade-dev://catalog-item/%2Fprivate", true),
    ).toBeNull()
  })
  test("opens Shopping screens only in development", () => {
    expect(resolveGreenTillQaPath("ewatrade-dev://shopping", true)).toBe(
      "/shopping",
    )
    expect(
      resolveGreenTillQaPath("ewatrade-dev://shopping/receipt/trip_1", true),
    ).toBe("/shopping/receipt/trip_1")
    expect(resolveGreenTillQaPath("ewatrade-dev://shopping/trips", true)).toBe(
      "/shopping/trips",
    )
    expect(resolveGreenTillQaPath("ewatrade-dev://shopping-access", true)).toBe(
      "/shopping-access",
    )
    expect(resolveGreenTillQaPath("ewatrade-dev://shopping-join", true)).toBe(
      "/shopping-join",
    )
    expect(resolveGreenTillQaPath("ewatrade-dev://shopping-secure", true)).toBe(
      "/shopping-secure",
    )
    expect(
      resolveGreenTillQaPath("ewatrade-dev://shopping-access", false),
    ).toBeNull()
    expect(
      resolveGreenTillQaPath("ewatrade-dev://shopping/receipt/trip_1", false),
    ).toBeNull()
    expect(
      resolveGreenTillQaPath("ewatrade-dev://shopping/cart/../admin", true),
    ).toBeNull()
  })
  test("opens only named local development fixtures, retaining state parameters", () => {
    expect(
      resolveGreenTillQaPath(
        "ewatrade-dev://qa-auth-onboarding-modal?view=login&theme=dark",
        true,
      ),
    ).toBe("/qa-auth-onboarding-modal?view=login&theme=dark")
    expect(
      resolveGreenTillQaPath("ewatrade-dev://qa-startup-splash-modal/", true),
    ).toBe("/qa-startup-splash-modal")
    expect(
      resolveGreenTillQaPath("ewatrade-dev://qa-owner-setup-modal", true),
    ).toBe("/qa-owner-setup-modal")
  })
  test("opens Quick Fill forms in development for QA", () => {
    expect(
      resolveGreenTillQaPath("ewatrade-dev://catalog-items-modal", true),
    ).toBe("/catalog-items-modal")
    expect(
      resolveGreenTillQaPath("ewatrade-dev://catalog-items-modal", false),
    ).toBeNull()
    expect(resolveGreenTillQaPath("ewatrade-dev://closeout-modal", true)).toBe(
      "/closeout-modal",
    )
    expect(
      resolveGreenTillQaPath("ewatrade-dev://closeout-modal", false),
    ).toBeNull()
  })
  test("batch 5 routes retain review state only in development", () => {
    for (const route of [
      "account",
      "business-switch-modal",
      "sync-status-modal",
      "payments-received-modal",
      "reports-modal",
      "finance-modal",
      "finance-accounts-modal",
      "finance-counts-modal",
      "finance-reports-modal",
      "finance-periods-modal",
      "finance-bank-modal",
      "app-lock-modal",
      "updates",
      "subscription-modal",
      "domain-management-modal",
      "account-privacy",
    ]) {
      expect(
        resolveGreenTillQaPath(`ewatrade-dev://${route}?qaState=offline`, true),
      ).toBe(`/${route}?qaState=offline`)
      expect(
        resolveGreenTillQaPath(`ewatrade-dev://${route}`, false),
      ).toBeNull()
    }
  })
  test("cannot open fixtures in a production build", () => {
    expect(
      resolveGreenTillQaPath("ewatrade-dev://qa-auth-onboarding-modal", false),
    ).toBeNull()
  })
  test("rejects public, preview, credentialed and unrelated routes", () => {
    for (const path of [
      "https://qa-auth-onboarding-modal",
      "ewatrade-preview://qa-auth-onboarding-modal",
      "ewatrade-dev://user@qa-auth-onboarding-modal",
      "ewatrade-dev://qa-auth-onboarding-modal:80",
      "ewatrade-dev://qa-auth-onboarding-modal/other",
      "ewatrade-dev://qa-auth-onboarding-modal#login",
      "ewatrade-dev://login",
      "/qa-auth-onboarding-modal",
      "bad url",
    ])
      expect(resolveGreenTillQaPath(path, true)).toBeNull()
  })
})

test("batch four routes remain development only", () => {
  for (const route of [
    "customer-book-modal",
    "customer-ledger-modal",
    "stock-intake-modal",
    "unit-conversion-modal",
    "closeout-modal",
    "global-search",
    "service-jobs-modal",
  ]) {
    expect(resolveGreenTillQaPath(`ewatrade-dev://${route}`, true)).toBe(
      `/${route}`,
    )
    expect(resolveGreenTillQaPath(`ewatrade-dev://${route}`, false)).toBeNull()
  }
})

test("assistant design previews are development-only named routes", () => {
  for (const route of ["setup-assistant", "ask-assistant"]) {
    expect(
      resolveGreenTillQaPath(`ewatrade-dev://${route}?qaState=offline`, true),
    ).toBe(`/${route}?qaState=offline`)
    expect(
      resolveGreenTillQaPath(`ewatrade-dev://${route}?qaState=offline`, false),
    ).toBeNull()
  }
})
