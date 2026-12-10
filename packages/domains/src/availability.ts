import { Resolver } from "node:dns/promises"

import { normalizeDomainName } from "./domain-name"

/**
 * "Is this name free?" without the registrar's own lookup (GO54's API has no
 * availability search outside WHMCS). Cheapest and most certain first:
 *
 * 1. DNS: a name with nameservers is registered. Instant; a missing name
 *    proves nothing (a registered name can have no DNS), so we go on.
 * 2. The registry's RDAP: Verisign for `.com`, NiRA for `.com.ng`. 200 means
 *    taken, 404 means free. A failing registry is skipped for a minute.
 *    DNS and RDAP run together, so the worst case stays under 2 s.
 * 3. Openprovider for .com.ng when the registry cannot answer.
 * 4. Dynadot's `search` command (API3), when `DYNADOT_API_KEY` is set.
 *
 * Throws `DomainAvailabilityUnknownError` when no source could answer, so the
 * caller reports the name as not checked rather than guessing.
 */
export type DomainAvailabilitySource =
  | "dns"
  | "rdap"
  | "openprovider"
  | "dynadot"

export type DomainAvailabilityVerdict = {
  available: boolean
  domain: string
  isPremium: boolean
  source: DomainAvailabilitySource
}

export type DomainAvailabilityChecker = (
  domain: string,
) => Promise<DomainAvailabilityVerdict>

export class DomainAvailabilityUnknownError extends Error {
  constructor(
    readonly domain: string,
    readonly reasons: string[],
  ) {
    // No domain in the message: the search service logs it, and its logs
    // never carry names.
    super(`Availability unknown: ${reasons.join("; ")}.`)
    this.name = "DomainAvailabilityUnknownError"
  }
}

export type DomainAvailabilityCheckerOptions = {
  /** Dynadot API3 key; without it, step 3 is skipped. */
  dynadotApiKey?: string | null
  dynadotBaseUrl?: string
  dnsTimeoutMs?: number
  dynadotTimeoutMs?: number
  fetch?: typeof fetch
  now?: () => number
  checkWithOpenprovider?: (
    domain: string,
  ) => Promise<Pick<DomainAvailabilityVerdict, "available" | "isPremium">>
  /** Skip an RDAP server for this long after it fails. Default 60 s. */
  rdapCooldownMs?: number
  rdapTimeoutMs?: number
  /** Resolves NS records; rejects with ENOTFOUND/ENODATA when there are none. */
  resolveNs?: (domain: string) => Promise<string[]>
}

export const DOMAIN_RDAP_SERVERS: Record<string, string> = {
  com: "https://rdap.verisign.com/com/v1",
  "com.ng": "https://rdap.nic.net.ng",
}

export const DYNADOT_API3_URL = "https://api.dynadot.com/api3.json"

class StepTimeout extends Error {}

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new StepTimeout(`${ms} ms`)), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {}
}

function reason(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

/** Dynadot's `search` answer for one name, or null when it can't be read. */
export function readDynadotSearch(
  payload: unknown,
  domain: string,
): { available: boolean; isPremium: boolean } | null {
  const response = asRecord(asRecord(payload).SearchResponse)
  const code = String(response.ResponseCode ?? response.SuccessCode ?? "")
  if (code !== "0") return null
  const results = Array.isArray(response.SearchResults)
    ? response.SearchResults
    : []
  const row = asRecord(
    results.find(
      (item) =>
        String(asRecord(item).DomainName ?? "").toLowerCase() === domain,
    ) ?? results[0],
  )
  const available = String(row.Available ?? "").toLowerCase()
  if (available !== "yes" && available !== "no") return null
  const price = String(row.Price ?? "").toLowerCase()
  return {
    available: available === "yes",
    isPremium: /\bpremium\b/.test(price) && !/not premium/.test(price),
  }
}

/**
 * NS lookups through public resolvers: the OS resolver took ~2 s for
 * uncached `.com.ng` names on the owner's Mac; 1.1.1.1 / 8.8.8.8 answer in
 * ~150 ms.
 */
function publicResolveNs() {
  const resolver = new Resolver({ timeout: 600, tries: 1 })
  resolver.setServers(["1.1.1.1", "8.8.8.8"])
  return (domain: string) => resolver.resolveNs(domain)
}

export function createDomainAvailabilityChecker(
  options: DomainAvailabilityCheckerOptions = {},
): DomainAvailabilityChecker {
  const doFetch = options.fetch ?? fetch
  const resolveNs = options.resolveNs ?? publicResolveNs()
  const now = options.now ?? Date.now
  const dnsTimeoutMs = options.dnsTimeoutMs ?? 800
  const rdapTimeoutMs = options.rdapTimeoutMs ?? 800
  const dynadotTimeoutMs = options.dynadotTimeoutMs ?? 1100
  const rdapCooldownMs = options.rdapCooldownMs ?? 60_000
  const dynadotKey = options.dynadotApiKey?.trim() || null
  const dynadotUrl = options.dynadotBaseUrl?.trim() || DYNADOT_API3_URL
  const rdapFailedAt = new Map<string, number>()

  async function viaDns(domain: string) {
    try {
      const records = await within(resolveNs(domain), dnsTimeoutMs)
      return records.length > 0 ? false : null
    } catch {
      // NXDOMAIN, no NS, or a slow resolver: not proof either way.
      return null
    }
  }

  async function viaRdap(domain: string, tld: string, reasons: string[]) {
    const server = DOMAIN_RDAP_SERVERS[tld]
    if (!server) return null
    const failedAt = rdapFailedAt.get(server)
    if (failedAt !== undefined && now() - failedAt < rdapCooldownMs) {
      reasons.push("rdap cooling down")
      return null
    }
    try {
      const response = await within(
        doFetch(`${server}/domain/${domain}`, {
          headers: { Accept: "application/rdap+json" },
        }),
        rdapTimeoutMs,
      )
      if (response.status === 200) return false
      if (response.status === 404) return true
      throw new Error(`rdap ${response.status}`)
    } catch (error) {
      rdapFailedAt.set(server, now())
      const message = reason(error)
      reasons.push(message.startsWith("rdap") ? message : `rdap ${message}`)
      return null
    }
  }

  async function viaDynadot(domain: string, reasons: string[]) {
    if (!dynadotKey) {
      reasons.push("dynadot not configured")
      return null
    }
    const url = new URL(dynadotUrl)
    url.searchParams.set("key", dynadotKey)
    url.searchParams.set("command", "search")
    url.searchParams.set("domain0", domain)
    url.searchParams.set("show_price", "1")
    try {
      const response = await within(doFetch(url), dynadotTimeoutMs)
      const payload = await response.json().catch(() => null)
      const verdict = readDynadotSearch(payload, domain)
      if (!response.ok || !verdict) {
        // e.g. {"Response":{"ResponseCode":"-1","Error":"invalid key"}}
        const body = asRecord(payload)
        const error = asRecord(body.Response ?? body.SearchResponse).Error
        reasons.push(
          `dynadot ${response.status}${error ? ` (${String(error).slice(0, 80)})` : ""}`,
        )
        return null
      }
      return verdict
    } catch (error) {
      // Never let the key reach a log line through a URL in the message.
      reasons.push(`dynadot ${reason(error).split(dynadotKey).join("[key]")}`)
      return null
    }
  }

  return async function checkDomainAvailability(input) {
    const { normalizedDomain: domain, tld } = normalizeDomainName(input)
    const reasons: string[] = []

    const [dns, rdap] = await Promise.all([
      viaDns(domain),
      viaRdap(domain, tld, reasons),
    ])
    if (dns === false) {
      return { available: false, domain, isPremium: false, source: "dns" }
    }
    if (rdap !== null) {
      return { available: rdap, domain, isPremium: false, source: "rdap" }
    }
    if (tld === "com.ng" && options.checkWithOpenprovider) {
      try {
        const result = await within(options.checkWithOpenprovider(domain), 2800)
        return {
          available: result.available,
          domain,
          isPremium: result.isPremium,
          source: "openprovider",
        }
      } catch {
        reasons.push("openprovider unavailable")
      }
    }
    const dynadot = await viaDynadot(domain, reasons)
    if (dynadot) return { ...dynadot, domain, source: "dynadot" }

    throw new DomainAvailabilityUnknownError(domain, reasons)
  }
}

/** The checker configured from env (`DYNADOT_API_KEY`, `DYNADOT_API_BASE_URL`). */
export function createDomainAvailabilityCheckerFromEnv(
  env: Record<string, string | undefined> = process.env,
  overrides: DomainAvailabilityCheckerOptions = {},
) {
  return createDomainAvailabilityChecker({
    dynadotApiKey: env.DYNADOT_API_KEY,
    dynadotBaseUrl: env.DYNADOT_API_BASE_URL,
    ...overrides,
  })
}
