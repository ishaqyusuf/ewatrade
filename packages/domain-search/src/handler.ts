// Runtime-neutral request handler for the domain search service.
// `server.ts` mounts it on Bun.serve; tests call it directly with fakes.
import {
  DOMAIN_PROVIDERS,
  type DomainAvailability,
  type DomainProvider,
  type DomainProviderName,
  createDomainProvider,
  normalizeDomainName,
  providerNameForDomain,
} from "@ewatrade/domains"
import {
  DOMAIN_SEARCH_MAX_DOMAINS,
  DOMAIN_SEARCH_PATHS,
  DOMAIN_SEARCH_SIGNATURE_HEADER,
  DOMAIN_SEARCH_TIMESTAMP_HEADER,
  type DomainSearchCheckResponse,
  type DomainSearchHealth,
  type DomainSearchProviderStatus,
  type DomainSearchResult,
  type DomainSearchResultError,
  verifyDomainSearchSignature,
} from "./contract"

export type DomainSearchHandlerOptions = {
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
  /** Max body size in bytes. Default 8 KiB. */
  maxBodyBytes?: number
  now?: () => number
  /** Concurrent calls per provider. Default 2. */
  providerConcurrency?: number
  /** Per provider call. Default 2000 ms (below the client's 2500 ms). */
  providerTimeoutMs?: number
  secret: string
  version?: string
  /**
   * Load slow registrar data (GO54's price list) at start-up so the first
   * search doesn't wait for it. The server turns this on; tests leave it off.
   */
  warmUp?: boolean
}

export type DomainSearchHandler = (request: Request) => Promise<Response>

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

function json(status: number, body: unknown) {
  return Response.json(body, { status })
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

type ParsedCheck =
  | { ok: true; domains: string[]; requestId: string }
  | { ok: false; message: string }

function parseCheckBody(raw: string): ParsedCheck {
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return { message: "Body must be JSON.", ok: false }
  }
  if (typeof body !== "object" || body === null) {
    return { message: "Body must be an object.", ok: false }
  }
  const { domains, requestId } = body as Record<string, unknown>
  if (
    typeof requestId !== "string" ||
    requestId.length < 1 ||
    requestId.length > 128
  ) {
    return { message: "requestId must be a string of 1-128 chars.", ok: false }
  }
  if (
    !Array.isArray(domains) ||
    domains.length < 1 ||
    domains.length > DOMAIN_SEARCH_MAX_DOMAINS
  ) {
    return {
      message: `domains must list 1-${DOMAIN_SEARCH_MAX_DOMAINS} names.`,
      ok: false,
    }
  }
  const normalized: string[] = []
  for (const value of domains) {
    if (typeof value !== "string" || value.length > 253) {
      return { message: "Each domain must be a string.", ok: false }
    }
    try {
      const { normalizedDomain } = normalizeDomainName(value)
      if (!normalized.includes(normalizedDomain)) {
        normalized.push(normalizedDomain)
      }
    } catch (error) {
      return {
        message: `${value}: ${error instanceof Error ? error.message : "invalid"}`,
        ok: false,
      }
    }
  }
  return { domains: normalized, ok: true, requestId }
}

export function createDomainSearchHandler(
  options: DomainSearchHandlerOptions,
): DomainSearchHandler {
  if (!options.secret?.trim()) {
    throw new Error("DOMAIN_SEARCH_SERVICE_SECRET is required.")
  }
  const secret = options.secret.trim()
  const now = options.now ?? Date.now
  const cacheTtlMs = options.cacheTtlMs ?? 60_000
  const cacheMaxEntries = options.cacheMaxEntries ?? 2000
  const failingWindowMs = options.failingWindowMs ?? 5 * 60_000
  const maxBodyBytes = options.maxBodyBytes ?? 8 * 1024
  const providerTimeoutMs = options.providerTimeoutMs ?? 2000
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
        log(
          `check via ${providerName}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        )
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

  async function readBody(request: Request): Promise<string | null> {
    const declared = Number(request.headers.get("content-length") ?? 0)
    if (declared > maxBodyBytes) return null
    const text = await request.text()
    return new TextEncoder().encode(text).length > maxBodyBytes ? null : text
  }

  return async function handle(request) {
    const url = new URL(request.url)
    const method = request.method.toUpperCase()
    // Accept a path prefix (e.g. hosting under /domain-search) but sign the route path.
    const route = Object.values(DOMAIN_SEARCH_PATHS).find((path) =>
      url.pathname.endsWith(path),
    )
    if (!route) return json(404, { error: "not_found" })

    const expectedMethod = route === DOMAIN_SEARCH_PATHS.check ? "POST" : "GET"
    if (method !== expectedMethod) {
      return json(405, { error: "method_not_allowed" })
    }

    const body = method === "GET" ? "" : await readBody(request)
    if (body === null) return json(413, { error: "body_too_large" })

    const verified = await verifyDomainSearchSignature({
      body,
      method,
      now: now(),
      path: route,
      secret,
      signature: request.headers.get(DOMAIN_SEARCH_SIGNATURE_HEADER),
      timestamp: request.headers.get(DOMAIN_SEARCH_TIMESTAMP_HEADER),
    })
    if (!verified.ok) {
      log(`${method} ${route} 401 (${verified.reason})`)
      return json(401, { error: "unauthorized" })
    }

    if (route === DOMAIN_SEARCH_PATHS.health) {
      const health: DomainSearchHealth = {
        ok: true,
        providers: Object.fromEntries(
          DOMAIN_PROVIDERS.map((name) => [name, providerStatus(name)]),
        ) as DomainSearchHealth["providers"],
        version,
      }
      return json(200, health)
    }

    const parsed = parseCheckBody(body)
    if (!parsed.ok) {
      return json(400, { error: "invalid_request", message: parsed.message })
    }
    const started = now()
    const results = await Promise.all(parsed.domains.map(checkOne))
    const response: DomainSearchCheckResponse = {
      checkedAt: new Date(now()).toISOString(),
      requestId: parsed.requestId,
      results,
    }
    log(
      `POST ${route} 200 ${parsed.domains.length} name(s) in ${now() - started} ms`,
    )
    return json(200, response)
  }
}
