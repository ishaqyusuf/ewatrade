import {
  DOMAIN_PROVIDERS,
  type DomainAvailability,
  type DomainProvider,
  type DomainProviderName,
  createDomainProvider,
  normalizeDomainName,
  providerNameForDomain,
} from "@ewatrade/domains"
import type { DomainSearchClient } from "./client"
import {
  DOMAIN_SEARCH_MAX_DOMAINS,
  type DomainSearchHealth,
  type DomainSearchProviderStatus,
  type DomainSearchResult,
  type DomainSearchResultError,
} from "./contract"

export type DomainLookupOptions = {
  /** Fresh results are reused for this long. Default 60 s. */
  cacheTtlMs?: number
  /** Max cached names. Default 2000. */
  cacheMaxEntries?: number
  env?: Record<string, string | undefined>
  /** A provider counts as failing for this long after an error. Default 5 min. */
  failingWindowMs?: number
  /** Returns a provider or throws when its credentials are missing. */
  getProvider?: (name: DomainProviderName) => DomainProvider
  log?: (line: string) => void
  now?: () => number
  /** Concurrent calls per provider. Default 2. */
  providerConcurrency?: number
  /** Per provider call. Default 4500 ms. */
  providerTimeoutMs?: number
  version?: string
  /**
   * Load slow registrar data (GO54's price list) at start-up so the first
   * search doesn't wait for it. The server turns this on; tests leave it off.
   */
  warmUp?: boolean
}

class Limiter {
  private active = 0
  private readonly queue: Array<() => void> = []
  constructor(private readonly max: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) {
      await new Promise<void>((resolve) => this.queue.push(resolve))
    }
    this.active += 1
    try {
      return await task()
    } finally {
      this.active -= 1
      this.queue.shift()?.()
    }
  }
}

class TimeoutError extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new TimeoutError("timeout")), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

function errorEntry(
  domain: string,
  code: DomainSearchResultError["error"]["code"],
  message: string,
): DomainSearchResultError {
  return { domain, error: { code, message } }
}

function memoizedEnvProviders(env: Record<string, string | undefined>) {
  const providers = new Map<DomainProviderName, DomainProvider>()
  return (name: DomainProviderName) => {
    const existing = providers.get(name)
    if (existing) return existing
    const provider = createDomainProvider(name, env)
    providers.set(name, provider)
    return provider
  }
}

/** Process-local lookup. Callers reuse an instance to share caching and concurrency limits. */
export function createDomainLookup(
  options: DomainLookupOptions = {},
): DomainSearchClient {
  const now = options.now ?? Date.now
  const cacheTtlMs = options.cacheTtlMs ?? 60_000
  const cacheMaxEntries = options.cacheMaxEntries ?? 2000
  const failingWindowMs = options.failingWindowMs ?? 5 * 60_000
  const providerTimeoutMs = options.providerTimeoutMs ?? 4500
  const version = options.version ?? "dev"
  const log = options.log ?? (() => {})
  const getProvider =
    options.getProvider ?? memoizedEnvProviders(options.env ?? process.env)

  if (options.warmUp) {
    for (const name of DOMAIN_PROVIDERS) {
      const provider = (() => {
        try {
          return getProvider(name) as DomainProvider & {
            getTldPricing?: () => Promise<unknown>
          }
        } catch {
          return null
        }
      })()
      provider?.getTldPricing?.().then(
        () => log(`warm-up: ${name} prices loaded`),
        () => log(`warm-up: ${name} prices not loaded`),
      )
    }
  }

  const limiters = new Map<DomainProviderName, Limiter>(
    DOMAIN_PROVIDERS.map((name) => [
      name,
      new Limiter(options.providerConcurrency ?? 2),
    ]),
  )
  const lastFailureAt = new Map<DomainProviderName, number>()
  const cache = new Map<
    string,
    { expiresAt: number; value: DomainAvailability }
  >()
  const inFlight = new Map<string, Promise<DomainSearchResult>>()

  function remember(domain: string, value: DomainAvailability) {
    cache.delete(domain)
    cache.set(domain, { expiresAt: now() + cacheTtlMs, value })
    while (cache.size > cacheMaxEntries) {
      const oldest = cache.keys().next().value
      if (oldest === undefined) break
      cache.delete(oldest)
    }
  }

  function providerOrNull(name: DomainProviderName) {
    try {
      return getProvider(name)
    } catch {
      return null
    }
  }

  async function checkOne(domain: string): Promise<DomainSearchResult> {
    const cached = cache.get(domain)
    if (cached && cached.expiresAt > now()) return cached.value
    const pending = inFlight.get(domain)
    if (pending) return pending

    const task = (async (): Promise<DomainSearchResult> => {
      const providerName = providerNameForDomain(domain)
      const provider = providerOrNull(providerName)
      if (!provider) {
        return errorEntry(
          domain,
          "provider_unconfigured",
          `${providerName} credentials are not set on the search service.`,
        )
      }
      const limiter = limiters.get(providerName) as Limiter
      try {
        const value = await limiter.run(() =>
          withTimeout(provider.checkAvailability(domain), providerTimeoutMs),
        )
        lastFailureAt.delete(providerName)
        remember(domain, value)
        return value
      } catch (error) {
        lastFailureAt.set(providerName, now())
        if (error instanceof TimeoutError) {
          log(`check via ${providerName}: timeout`)
          return errorEntry(
            domain,
            "provider_timeout",
            `${providerName} did not answer in ${providerTimeoutMs} ms.`,
          )
        }
        log(`check via ${providerName}: provider error`)
        return errorEntry(
          domain,
          "provider_error",
          `${providerName} could not check this name.`,
        )
      }
    })().finally(() => inFlight.delete(domain))

    inFlight.set(domain, task)
    return task
  }

  function providerStatus(
    name: DomainProviderName,
  ): DomainSearchProviderStatus {
    if (!providerOrNull(name)) return "unconfigured"
    const failedAt = lastFailureAt.get(name)
    return failedAt !== undefined && now() - failedAt < failingWindowMs
      ? "failing"
      : "ready"
  }

  return {
    async health() {
      return {
        ok: true,
        providers: Object.fromEntries(
          DOMAIN_PROVIDERS.map((name) => [name, providerStatus(name)]),
        ) as DomainSearchHealth["providers"],
        status: "ok",
        version,
      }
    },
    async check(domains) {
      if (domains.length < 1 || domains.length > DOMAIN_SEARCH_MAX_DOMAINS) {
        return { reason: "bad_response", status: "offline" }
      }
      let normalized: string[]
      try {
        normalized = [
          ...new Set(
            domains.map((name) => normalizeDomainName(name).normalizedDomain),
          ),
        ]
      } catch {
        return { reason: "bad_response", status: "offline" }
      }
      const results = await Promise.all(normalized.map(checkOne))
      return { checkedAt: new Date(now()).toISOString(), results, status: "ok" }
    },
  }
}
