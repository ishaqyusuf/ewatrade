import { z } from "zod"
import { webMonthlyPriceReference } from "./pricing"

export const paidPlanSchema = z.enum(["starter", "growth", "pro"])
export type WebPlanId = z.infer<typeof paidPlanSchema>
export type WebBillingProvider = "paystack"
export type WebBillingEnvironment = "sandbox" | "production"
export type BillingEnvironment = Record<string, string | undefined>

const webBillingProductSchema = z
  .object({
    provider: z.literal("paystack"),
    planId: paidPlanSchema,
    productId: z.string().trim().min(1).max(160),
    currency: z.enum(["NGN", "USD"]),
    amountMinor: z.number().int().positive().max(99_999_999),
    referenceNgnMinor: z.number().int().positive(),
    countries: z.array(z.string().regex(/^[A-Z]{2}$/)).min(1),
  })
  .strict()
export type WebBillingProduct = z.infer<typeof webBillingProductSchema>

// Keep retired plan codes available for late Paystack subscription callbacks.
function configuredProducts(env: BillingEnvironment) {
  let raw: unknown
  try {
    raw = JSON.parse(env.WEB_BILLING_PRODUCTS ?? "")
  } catch {
    return []
  }
  const parsed = z.array(webBillingProductSchema).min(1).safeParse(raw)
  if (!parsed.success) return []
  const ids = new Set<string>()
  const countryPlans = new Set<string>()
  for (const product of parsed.data) {
    const identity = `${product.provider}:${product.productId}`
    if (
      ids.has(identity) ||
      new Set(product.countries).size !== product.countries.length
    )
      return []
    ids.add(identity)
    for (const country of product.countries) {
      const reference = webMonthlyPriceReference(product.planId, country)
      const legacyPro =
        product.planId === "pro" &&
        product.referenceNgnMinor ===
          (reference?.region === "africa" ? 3_000_000 : 3_600_000)
      const key = `${country}:${product.planId}:${product.referenceNgnMinor}`
      if (
        !reference ||
        (!legacyPro && product.referenceNgnMinor !== reference.amountMinor) ||
        countryPlans.has(key)
      )
        return []
      countryPlans.add(key)
    }
    if (!/^PLN_[A-Za-z0-9]+$/.test(product.productId)) return []
    if (
      product.currency === "NGN" &&
      product.amountMinor !== product.referenceNgnMinor
    )
      return []
    // A saved USD quote is not permission to use an unapproved settlement account.
    if (
      product.currency === "USD" &&
      (product.countries.includes("NG") || env.PAYSTACK_USD_ENABLED !== "true")
    )
      return []
  }
  return parsed.data
}

/** Only current prices may be listed or sent to checkout. */
export function webBillingProducts(env: BillingEnvironment = process.env) {
  return configuredProducts(env).filter(
    (product) =>
      webMonthlyPriceReference(product.planId, product.countries[0] ?? null)
        ?.amountMinor === product.referenceNgnMinor,
  )
}

export function webBillingProductForReceipt(
  planCode: unknown,
  env: BillingEnvironment,
) {
  return configuredProducts(env).find(
    (product) => product.productId === planCode,
  )
}

export function webBillingEnvironment(
  env: BillingEnvironment = process.env,
): WebBillingEnvironment | null {
  const value = env.WEB_BILLING_ENVIRONMENT
  return value === "sandbox" || value === "production" ? value : null
}

/** Territory must come from verified billing context, never locale/IP/GPS. */
export function webBillingProduct(
  planId: WebPlanId,
  country: string | null,
  env: BillingEnvironment = process.env,
) {
  if (!country || !/^[A-Z]{2}$/.test(country)) return null
  const provider = "paystack"
  const matches = webBillingProducts(env).filter(
    (p) =>
      p.provider === provider &&
      p.planId === planId &&
      p.countries.includes(country),
  )
  return matches.length === 1 ? (matches[0] ?? null) : null
}

export function isWebProviderConfigured(
  provider: WebBillingProvider,
  env: BillingEnvironment = process.env,
) {
  const environment = webBillingEnvironment(env)
  if (!environment) return false
  return (
    provider === "paystack" &&
    isPaystackServerKey(
      env.PAYSTACK_SUBSCRIPTION_SECRET_KEY ?? "",
      environment,
    ) &&
    paystackWebhookSecrets(env).length > 0
  )
}

/**
 * Any server key for the mode (secret sk_ or restricted); never a public pk_.
 * Live accounts on restricted keys have no sk_ at all. The API client uses the
 * same rule, so a key that passes configuration can also call Paystack.
 */
export function isPaystackServerKey(
  key: string,
  environment: WebBillingEnvironment,
) {
  const mode = environment === "production" ? "live" : "test"
  return new RegExp(`^(?!pk_)[a-z]{2}_${mode}_[A-Za-z0-9]`).test(key)
}

/**
 * Secrets that authenticate Paystack events. The signing secret (whsec_) signs
 * `Paystack-Signature`; only a full secret key (sk_) signs the legacy
 * `x-paystack-signature`. A restricted key signs nothing.
 */
export function paystackWebhookSecrets(env: BillingEnvironment = process.env) {
  const secrets: Array<{ kind: "signing" | "legacy"; secret: string }> = []
  const signing = env.PAYSTACK_SUBSCRIPTION_WEBHOOK_SECRET?.trim() ?? ""
  if (/^whsec_[A-Za-z0-9_]+$/.test(signing))
    secrets.push({ kind: "signing", secret: signing })
  const key = env.PAYSTACK_SUBSCRIPTION_SECRET_KEY?.trim() ?? ""
  if (/^sk_(live|test)_/.test(key))
    secrets.push({ kind: "legacy", secret: key })
  return secrets
}

export function isWebCheckoutEnabled(env: BillingEnvironment = process.env) {
  const environment = webBillingEnvironment(env)
  return Boolean(
    environment &&
      env.WEB_BILLING_ENABLED === "true" &&
      env.WEB_BILLING_RECONCILIATION_ENABLED === "true" &&
      env.OWNER_BILLING_ENABLED === "true" &&
      env.STORE_BILLING_ENVIRONMENT === environment &&
      (environment !== "production" ||
        env.WEB_BILLING_RELEASE_APPROVED === "true") &&
      (env.APP_ENV !== "production" || environment === "production"),
  )
}

export function isWebReconciliationConfigured(
  env: BillingEnvironment = process.env,
) {
  const environment = webBillingEnvironment(env)
  return Boolean(
    environment &&
      isWebProviderConfigured("paystack", env) &&
      env.WEB_BILLING_RECONCILIATION_ENABLED === "true" &&
      env.OWNER_BILLING_ENABLED === "true" &&
      env.STORE_BILLING_ENVIRONMENT === environment &&
      (env.APP_ENV !== "production" || environment === "production"),
  )
}

/** Reviewed billing territories keyed by opaque owner account UUID; never request input. */
export function webBillingOwnerCountry(
  accountId: string,
  env: BillingEnvironment = process.env,
) {
  try {
    const countries = z
      .record(z.uuid(), z.string().regex(/^[A-Z]{2}$/))
      .parse(JSON.parse(env.WEB_BILLING_OWNER_COUNTRIES ?? ""))
    return countries[accountId] ?? null
  } catch {
    return null
  }
}

/**
 * Reviewed owner territory first; otherwise a Nigerian business bills as NG.
 * Safe without review: NG is the base price, and a non-Nigerian card cannot pay
 * an NGN checkout until Paystack approves international payments. Every other
 * territory still needs a reviewed WEB_BILLING_OWNER_COUNTRIES entry.
 */
export function webBillingCountry(
  input: {
    accountId: string
    business: { countryCode: string | null; currencyCode: string | null }
  },
  env: BillingEnvironment = process.env,
) {
  const reviewed = webBillingOwnerCountry(input.accountId, env)
  if (reviewed) return reviewed
  const { countryCode, currencyCode } = input.business
  if (countryCode === "NG") return "NG"
  if (!countryCode && currencyCode === "NGN") return "NG"
  return null
}
