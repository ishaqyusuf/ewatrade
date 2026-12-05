import {
  type DomainSearchCheckOutcome,
  type DomainSearchClient,
  createDomainSearchClient,
  isDomainSearchResultError,
} from "@ewatrade/domain-search/client"
import {
  type DomainAvailability,
  type DomainMoney,
  calculateDomainRetailPrice,
  getDomainPricingConfig,
  normalizeDomainName,
} from "@ewatrade/domains"

export type DomainTld = "com.ng" | "com"
export const DOMAIN_TLDS: readonly DomainTld[] = ["com.ng", "com"]

export type DomainSearchCheck = Pick<DomainSearchClient, "check">

let cachedClient: { client: DomainSearchClient; key: string } | null = null

/**
 * One client per process so its offline memory (~30 s) is shared by every
 * request. Reads DOMAIN_SEARCH_SERVICE_URL / DOMAIN_SEARCH_SERVICE_SECRET;
 * missing config answers "offline: unconfigured" without a network call.
 */
export function domainSearchClientFromEnv(
  env: Record<string, string | undefined> = process.env,
): DomainSearchClient {
  const baseUrl = env.DOMAIN_SEARCH_SERVICE_URL?.trim() ?? ""
  const secret = env.DOMAIN_SEARCH_SERVICE_SECRET?.trim() ?? ""
  const key = `${baseUrl}\u0000${secret}`
  if (cachedClient?.key !== key) {
    cachedClient = {
      client: createDomainSearchClient({ baseUrl, secret }),
      key,
    }
  }
  return cachedClient.client
}

export type ParsedDomainQuery =
  | { status: "ok"; label: string; tld: DomainTld; domains: string[] }
  | { status: "invalid"; message: string }

/**
 * Accepts `acme`, `acme.com`, `acme.com.ng`, `www.acme.com`,
 * `https://acme.com.ng/shop`. A typed ending wins over the selected one.
 * Returns the chosen domain first, then the other ending.
 */
export function parseDomainQuery(
  query: string,
  selectedTld: DomainTld,
): ParsedDomainQuery {
  const host = query
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .split(/[/?#]/)[0]
    ?.replace(/\.$/, "")
    .replace(/^www\./, "")

  if (!host) return { status: "invalid", message: "Enter a name to search." }

  const typedTld: DomainTld | null = host.endsWith(".com.ng")
    ? "com.ng"
    : host.endsWith(".com")
      ? "com"
      : null
  const tld = typedTld ?? selectedTld
  const label = typedTld ? host.slice(0, -(typedTld.length + 1)) : host

  if (label.includes(".")) {
    return {
      status: "invalid",
      message: "Only .com.ng and .com names are available.",
    }
  }

  try {
    const chosen = normalizeDomainName(`${label}.${tld}`)
    const other = DOMAIN_TLDS.find((item) => item !== tld) as DomainTld
    return {
      domains: [chosen.normalizedDomain, `${chosen.label}.${other}`],
      label: chosen.label,
      status: "ok",
      tld,
    }
  } catch (error) {
    return {
      status: "invalid",
      message: error instanceof Error ? error.message : "Enter a valid name.",
    }
  }
}

export type RetailMoney = { amountMinor: number; currencyCode: string }

export type DomainRetail = {
  exchangeRate: string | null
  providerCost: DomainMoney
  registration: RetailMoney
  renewal: RetailMoney | null
}

/** Retail NGN through the existing pricing config; null when unpriceable. */
export function retailPriceForAvailability(
  availability: Pick<DomainAvailability, "registrationPrice" | "renewalPrice">,
  env: Record<string, string | undefined> = process.env,
): DomainRetail | null {
  if (availability.registrationPrice.amountMinor <= 0) return null
  try {
    const registration = calculateDomainRetailPrice(
      availability.registrationPrice,
      getDomainPricingConfig(availability.registrationPrice.currencyCode, env),
    )
    const renewal = availability.renewalPrice
      ? calculateDomainRetailPrice(
          availability.renewalPrice,
          getDomainPricingConfig(availability.renewalPrice.currencyCode, env),
        ).retailPrice
      : null
    return {
      exchangeRate: registration.exchangeRate,
      providerCost: registration.providerCost,
      registration: registration.retailPrice,
      renewal,
    }
  } catch {
    // Missing exchange rate or bad provider price: show, but don't sell.
    return null
  }
}

export type DomainSearchResultView = {
  available: boolean
  domain: string
  isPremium: boolean
  price: RetailMoney | null
  /** Premium names and unpriceable names are shown but not sold at launch. */
  purchasable: boolean
  renewal: RetailMoney | null
  tld: DomainTld
}

export type DomainSearchResponse =
  | {
      status: "ok"
      name: string
      checkedAt: string
      results: DomainSearchResultView[]
      suggestions: DomainSearchResultView[]
    }
  | { status: "offline"; domain: string }
  | { status: "invalid"; message: string }
  | { status: "disabled" }

export function toResultView(
  availability: DomainAvailability,
  env?: Record<string, string | undefined>,
): DomainSearchResultView {
  const parsed = normalizeDomainName(availability.domain)
  const retail = availability.available
    ? retailPriceForAvailability(availability, env)
    : null
  return {
    available: availability.available,
    domain: parsed.normalizedDomain,
    isPremium: availability.isPremium,
    price: retail?.registration ?? null,
    purchasable: availability.available && !availability.isPremium && !!retail,
    renewal: retail?.renewal ?? null,
    tld: parsed.tld,
  }
}

const SUGGESTION_PATTERNS = [
  (label: string) => `${label}ng`,
  (label: string) => `${label}hq`,
  (label: string) => `get${label}`,
  (label: string) => `${label}store`,
  (label: string) => `shop${label}`,
  (label: string) => `${label}online`,
]
export const MAX_DOMAIN_SUGGESTIONS = 3

export function suggestionCandidates(label: string, tld: DomainTld) {
  const seen = new Set<string>()
  const out: string[] = []
  for (const pattern of SUGGESTION_PATTERNS) {
    const candidate = pattern(label)
    if (candidate.length > 63 || seen.has(candidate)) continue
    seen.add(candidate)
    out.push(`${candidate}.${tld}`)
  }
  return out
}

function availabilityOf(outcome: DomainSearchCheckOutcome, domain: string) {
  if (outcome.status !== "ok") return null
  const result = outcome.results.find((item) => item.domain === domain)
  if (!result || isDomainSearchResultError(result)) return null
  return result
}

/**
 * Close alternatives for a taken name: one bounded extra check, available
 * and purchasable only. Never throws; offline gives no suggestions.
 */
export async function findDomainSuggestions(
  client: DomainSearchCheck,
  input: { label: string; tld: DomainTld },
  env?: Record<string, string | undefined>,
) {
  const candidates = suggestionCandidates(input.label, input.tld)
  if (!candidates.length) return []
  const outcome = await client.check(candidates).catch(() => null)
  if (!outcome || outcome.status !== "ok") return []
  return candidates
    .map((domain) => availabilityOf(outcome, domain))
    .filter((item): item is DomainAvailability => Boolean(item))
    .map((item) => toResultView(item, env))
    .filter((item) => item.purchasable)
    .slice(0, MAX_DOMAIN_SUGGESTIONS)
}

/** The public search: both endings, retail prices, suggestions if taken. */
export async function searchDomains(
  client: DomainSearchCheck,
  input: { query: string; tld: DomainTld },
  env?: Record<string, string | undefined>,
): Promise<DomainSearchResponse> {
  const parsed = parseDomainQuery(input.query, input.tld)
  if (parsed.status === "invalid") return parsed
  const [chosen] = parsed.domains as [string, string]
  const outcome = await client.check(parsed.domains)
  const chosenAvailability = availabilityOf(outcome, chosen)

  if (outcome.status !== "ok" || !chosenAvailability) {
    return { status: "offline", domain: chosen }
  }

  const results = parsed.domains
    .map((domain) => availabilityOf(outcome, domain))
    .filter((item): item is DomainAvailability => Boolean(item))
    .map((item) => toResultView(item, env))
  const chosenView = results[0] as DomainSearchResultView
  const suggestions = chosenView.purchasable
    ? []
    : await findDomainSuggestions(
        client,
        { label: parsed.label, tld: parsed.tld },
        env,
      )

  return {
    checkedAt: outcome.checkedAt,
    name: parsed.label,
    results,
    status: "ok",
    suggestions,
  }
}

export type SingleDomainCheck =
  | { status: "offline" }
  | { status: "taken"; availability: DomainAvailability }
  | { status: "available"; availability: DomainAvailability }

/** One name through the service; a per-name provider error counts as offline. */
export async function checkSingleDomain(
  client: DomainSearchCheck,
  domain: string,
): Promise<SingleDomainCheck> {
  const outcome = await client.check([domain]).catch(() => null)
  if (!outcome) return { status: "offline" }
  const availability = availabilityOf(outcome, domain)
  if (!availability) return { status: "offline" }
  return availability.available
    ? { availability, status: "available" }
    : { availability, status: "taken" }
}
