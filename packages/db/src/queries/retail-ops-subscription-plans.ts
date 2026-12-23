// Plan catalogue shared by the API, dashboard, mobile and marketing pricing.
// Pure data: safe to import from client components (no Prisma imports).

import { monthlyPriceLabel } from "@ewatrade/utils/subscription-pricing"

export type RetailOpsPlanId = "free" | "starter" | "growth" | "pro"

/** Plans that can be bought through the App Store or Google Play; never Free. */
export type RetailOpsPaidPlanId = Exclude<RetailOpsPlanId, "free">

export type RetailOpsPlanLimits = {
  /** Published storefront items; null means the full catalog within catalog capacity. */
  storefrontItems: number | null
  businesses: number
  offlineDevices: number
  /** Commercial orders created per calendar month; null means unlimited. */
  ordersPerMonth: number | null
  products: number | null
  reportsHistoryDays: number
  staff: number
}

/** Paid-tier capabilities the Free plan leaves out. */
export type RetailOpsPlanFeature =
  | "advancedReports"
  | "attachments"
  | "customerMessages"
  | "finance"
  | "invoices"
  | "multipleBusinesses"
  | "orderReminders"
  | "staff"
  | "suppliers"

export type RetailOpsSubscriptionPlan = {
  description: string
  features: RetailOpsPlanFeature[]
  id: RetailOpsPlanId
  limits: RetailOpsPlanLimits
  name: string
  priceLabel: string
  supportLabel: string
}

const PAID_FEATURES: RetailOpsPlanFeature[] = [
  "advancedReports",
  "attachments",
  "finance",
  "invoices",
  "multipleBusinesses",
  "orderReminders",
  "staff",
  "suppliers",
]

export const RETAIL_OPS_SUBSCRIPTION_PLANS: RetailOpsSubscriptionPlan[] = [
  {
    description: "For one owner selling a few products.",
    features: [],
    id: "free",
    limits: {
      storefrontItems: 10,
      businesses: 1,
      offlineDevices: 1,
      ordersPerMonth: 50,
      products: 10,
      reportsHistoryDays: 30,
      staff: 0,
    },
    name: "Free",
    priceLabel: "Free forever",
    supportLabel: "Community support",
  },
  {
    description: "For one shop starting with simple sales and stock tracking.",
    features: PAID_FEATURES,
    id: "starter",
    limits: {
      storefrontItems: null,
      businesses: 1,
      offlineDevices: 1,
      ordersPerMonth: null,
      products: 100,
      reportsHistoryDays: 30,
      staff: 2,
    },
    name: "Starter",
    priceLabel: monthlyPriceLabel("starter"),
    supportLabel: "Standard support",
  },
  {
    description: "For growing teams that need more staff and history.",
    features: [...PAID_FEATURES, "customerMessages"],
    id: "growth",
    limits: {
      storefrontItems: null,
      businesses: 3,
      offlineDevices: 5,
      ordersPerMonth: null,
      products: 1000,
      reportsHistoryDays: 180,
      staff: 10,
    },
    name: "Growth",
    priceLabel: monthlyPriceLabel("growth"),
    supportLabel: "Priority support",
  },
  {
    description: "For businesses with many stores and lots of orders.",
    features: [...PAID_FEATURES, "customerMessages"],
    id: "pro",
    limits: {
      storefrontItems: null,
      businesses: 10,
      offlineDevices: 20,
      ordersPerMonth: null,
      products: null,
      reportsHistoryDays: 730,
      staff: 50,
    },
    name: "Pro",
    priceLabel: monthlyPriceLabel("pro"),
    supportLabel: "Dedicated support",
  },
]

/** Plan a new business starts on while paid billing is off (launch period). */
export const RETAIL_OPS_LAUNCH_DEFAULT_PLAN_ID: RetailOpsPlanId = "starter"

export const RETAIL_OPS_PLAN_IDS: RetailOpsPlanId[] =
  RETAIL_OPS_SUBSCRIPTION_PLANS.map((plan) => plan.id)

/** Short names for plan cards; "invoices" are Order receipts in the product. */
export const RETAIL_OPS_PLAN_FEATURE_LABELS: Record<
  RetailOpsPlanFeature,
  string
> = {
  customerMessages: "Customer messages",
  advancedReports: "Advanced reports",
  attachments: "Photos, videos and documents",
  finance: "Finance",
  invoices: "Receipts and invoices",
  multipleBusinesses: "More than one business",
  orderReminders: "Order reminder emails",
  staff: "Staff accounts",
  suppliers: "Suppliers and purchases",
}

/** Completes "Upgrade from Free to …" in server errors and locked UI. */
export const RETAIL_OPS_PLAN_FEATURE_ACTIONS: Record<
  RetailOpsPlanFeature,
  string
> = {
  customerMessages: "message customers on WhatsApp",
  advancedReports: "use advanced reports",
  attachments: "attach photos, videos and documents",
  finance: "use finance",
  invoices: "generate receipts",
  multipleBusinesses: "add another business",
  orderReminders: "send order reminders",
  staff: "add staff",
  suppliers: "manage suppliers and purchases",
}

export function isRetailOpsPlanId(value: unknown): value is RetailOpsPlanId {
  return RETAIL_OPS_PLAN_IDS.includes(value as RetailOpsPlanId)
}

export function findRetailOpsPlan(planId: RetailOpsPlanId) {
  return RETAIL_OPS_SUBSCRIPTION_PLANS.find((plan) => plan.id === planId)
}

export function planHasFeature(
  plan: Pick<RetailOpsSubscriptionPlan, "features">,
  feature: RetailOpsPlanFeature,
) {
  return plan.features.includes(feature)
}

/**
 * Storefront requests entitlement: product order requests, service requests
 * and the WhatsApp enquiry link on a published storefront. On for every plan
 * that can publish a store (Free included, within its item and monthly order
 * caps). `customerMessages` gates only advanced messaging (templates, AI
 * drafts, store conversations), never a customer's first request.
 */
export function planAllowsStorefrontRequests(
  plan: Pick<RetailOpsSubscriptionPlan, "limits">,
) {
  return plan.limits.storefrontItems === null || plan.limits.storefrontItems > 0
}

/** Plan-card line for the storefront requests entitlement. */
export const RETAIL_OPS_STOREFRONT_REQUESTS_LABEL =
  "Order and service requests from your website"

export function getRetailOpsPlanFeatureUpgradeMessage(
  plan: Pick<RetailOpsSubscriptionPlan, "name">,
  feature: RetailOpsPlanFeature,
) {
  return `Upgrade from ${plan.name} to ${RETAIL_OPS_PLAN_FEATURE_ACTIONS[feature]}.`
}

/**
 * Monthly order caps count calendar months in UTC, so every API region and
 * device agrees on when the allowance resets.
 */
export function getRetailOpsOrderPeriodStart(now: Date = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
}
