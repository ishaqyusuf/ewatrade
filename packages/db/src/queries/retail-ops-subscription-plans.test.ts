import { expect, test } from "bun:test"
import {
  RETAIL_OPS_LAUNCH_DEFAULT_PLAN_ID,
  RETAIL_OPS_SUBSCRIPTION_PLANS,
  findRetailOpsPlan,
  planAllowsStorefrontRequests,
  planHasFeature,
} from "./retail-ops-subscription-plans"

test("every plan that can publish a store takes storefront requests", () => {
  for (const plan of RETAIL_OPS_SUBSCRIPTION_PLANS)
    expect(planAllowsStorefrontRequests(plan)).toBe(true)
  const launch = findRetailOpsPlan(RETAIL_OPS_LAUNCH_DEFAULT_PLAN_ID)
  expect(launch && planAllowsStorefrontRequests(launch)).toBe(true)
})

test("Free keeps its storefront and order caps", () => {
  const free = findRetailOpsPlan("free")
  expect(free?.limits.storefrontItems).toBe(10)
  expect(free?.limits.ordersPerMonth).toBe(50)
})

test("a plan with no storefront items takes no storefront requests", () => {
  expect(
    planAllowsStorefrontRequests({ limits: { storefrontItems: 0 } } as never),
  ).toBe(false)
})

test("customer messages stay an advanced Growth and Pro feature", () => {
  expect(
    RETAIL_OPS_SUBSCRIPTION_PLANS.filter((plan) =>
      planHasFeature(plan, "customerMessages"),
    ).map((plan) => plan.id),
  ).toEqual(["growth", "pro"])
})
