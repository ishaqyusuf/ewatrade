// Signed client for the domain search service. Node/Vercel-safe.
import {
  DOMAIN_SEARCH_PATHS,
  type DomainSearchCheckResponse,
  type DomainSearchHealth,
  type DomainSearchOffline,
  type DomainSearchOfflineReason,
  type DomainSearchResult,
  signDomainSearchRequest,
} from "./contract"

export type DomainSearchCheckOk = {
  checkedAt: string
  results: DomainSearchResult[]
  status: "ok"
}

export type DomainSearchCheckOutcome = DomainSearchCheckOk | DomainSearchOffline

export type DomainSearchHealthOutcome =
  | (DomainSearchHealth & { status: "ok" })
  | DomainSearchOffline

export type DomainSearchClient = {
  check(domains: string[]): Promise<DomainSearchCheckOutcome>
  health(): Promise<DomainSearchHealthOutcome>
}

export type DomainSearchClientOptions = {
  baseUrl: string | null | undefined
  fetch?: typeof globalThis.fetch
  /** How long an offline answer is remembered. Default 30 s. */
  offlineMemoryMs?: number
  now?: () => number
  secret: string | null | undefined
  timeoutMs?: number
}

const DEFAULT_TIMEOUT_MS = 2500
const DEFAULT_OFFLINE_MEMORY_MS = 30_000

class OfflineError extends Error {
  constructor(
    readonly reason: DomainSearchOfflineReason,
    readonly remember = true,
  ) {
    super(reason)
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

function isResult(value: unknown): value is DomainSearchResult {
  if (!isObject(value) || typeof value.domain !== "string") return false
  if (isObject(value.error)) return typeof value.error.code === "string"
  return (
    typeof value.available === "boolean" &&
    typeof value.provider === "string" &&
    isObject(value.registrationPrice)
  )
}

function isCheckResponse(
  value: unknown,
  requestId: string,
): value is DomainSearchCheckResponse {
  return (
    isObject(value) &&
    value.requestId === requestId &&
    typeof value.checkedAt === "string" &&
    Array.isArray(value.results) &&
    value.results.every(isResult)
  )
}

function isHealth(value: unknown): value is DomainSearchHealth {
  return (
    isObject(value) &&
    value.ok === true &&
    typeof value.version === "string" &&
    isObject(value.providers)
  )
}

function randomRequestId() {
  return globalThis.crypto.randomUUID()
}

export function createDomainSearchClient(
  options: DomainSearchClientOptions,
): DomainSearchClient {
  const baseUrl = options.baseUrl?.trim().replace(/\/+$/, "") || null
  const secret = options.secret?.trim() || null
  const fetchImpl = options.fetch ?? globalThis.fetch
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const offlineMemoryMs = options.offlineMemoryMs ?? DEFAULT_OFFLINE_MEMORY_MS
  const now = options.now ?? Date.now
  let offlineUntil = 0
  let offlineReason: DomainSearchOfflineReason | null = null

  function offline(reason: DomainSearchOfflineReason): DomainSearchOffline {
    return { reason, status: "offline" }
  }

  async function request(
    method: "GET" | "POST",
    path: string,
    body: string,
  ): Promise<unknown> {
    const headers = await signDomainSearchRequest({
      body,
      method,
      now: now(),
      path,
      secret: secret as string,
    })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    let response: Response
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        body: method === "GET" ? undefined : body,
        headers: {
          ...headers,
          ...(method === "GET" ? {} : { "content-type": "application/json" }),
        },
        method,
        signal: controller.signal,
      })
    } catch {
      throw new OfflineError(
        controller.signal.aborted ? "timeout" : "unreachable",
      )
    } finally {
      clearTimeout(timer)
    }
    if (response.status === 401 || response.status === 403) {
      throw new OfflineError("unauthorized")
    }
    if (!response.ok) {
      // 4xx other than auth is a caller problem, not an outage: don't remember it.
      throw new OfflineError("bad_response", response.status >= 500)
    }
    try {
      return await response.json()
    } catch {
      throw new OfflineError("bad_response")
    }
  }

  async function guarded<T>(
    run: () => Promise<T>,
  ): Promise<T | DomainSearchOffline> {
    if (!baseUrl || !secret) return offline("unconfigured")
    if (offlineReason && now() < offlineUntil) return offline(offlineReason)
    try {
      const value = await run()
      offlineReason = null
      offlineUntil = 0
      return value
    } catch (error) {
      const reason =
        error instanceof OfflineError ? error.reason : "bad_response"
      if (!(error instanceof OfflineError) || error.remember) {
        offlineReason = reason
        offlineUntil = now() + offlineMemoryMs
      }
      return offline(reason)
    }
  }

  return {
    check(domains) {
      return guarded(async () => {
        const requestId = randomRequestId()
        const body = JSON.stringify({ domains, requestId })
        const json = await request("POST", DOMAIN_SEARCH_PATHS.check, body)
        if (!isCheckResponse(json, requestId)) {
          throw new OfflineError("bad_response")
        }
        return {
          checkedAt: json.checkedAt,
          results: json.results,
          status: "ok" as const,
        }
      })
    },
    health() {
      return guarded(async () => {
        const json = await request("GET", DOMAIN_SEARCH_PATHS.health, "")
        if (!isHealth(json)) throw new OfflineError("bad_response")
        return { ...json, status: "ok" as const }
      })
    },
  }
}

export * from "./contract"
