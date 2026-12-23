/** Monthly NGN list prices in kobo. A provider quote controls the actual charge. */
export const MONTHLY_PRICE_MINOR = {
  starter: 500_000,
  growth: 1_500_000,
  pro: 3_500_000,
} as const

function naira(plan: keyof typeof MONTHLY_PRICE_MINOR) {
  return `₦${(MONTHLY_PRICE_MINOR[plan] / 100).toLocaleString("en-NG")}`
}

export function monthlyPriceLabel(plan: keyof typeof MONTHLY_PRICE_MINOR) {
  return `${naira(plan)}/month`
}

export const monthlyPlanSummary = `Starter ${naira("starter")}, Growth ${naira("growth")} and Pro ${naira("pro")}`
