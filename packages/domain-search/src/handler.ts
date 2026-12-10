import { normalizeDomainName } from "@ewatrade/domains"
import {
  DOMAIN_SEARCH_MAX_DOMAINS,
  DOMAIN_SEARCH_PATHS,
  DOMAIN_SEARCH_SIGNATURE_HEADER,
  DOMAIN_SEARCH_TIMESTAMP_HEADER,
  type DomainSearchCheckResponse,
  verifyDomainSearchSignature,
} from "./contract"
import { type DomainLookupOptions, createDomainLookup } from "./lookup"

export type DomainSearchHandlerOptions = DomainLookupOptions & {
  maxBodyBytes?: number
  secret: string
}

export type DomainSearchHandler = (request: Request) => Promise<Response>

function json(status: number, body: unknown) {
  return Response.json(body, { status })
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
  const log = options.log ?? (() => {})
  const maxBodyBytes = options.maxBodyBytes ?? 8 * 1024
  const lookup = createDomainLookup({ providerTimeoutMs: 2000, ...options })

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
      const health = await lookup.health()
      if (health.status !== "ok") return json(503, { error: "unavailable" })
      return json(200, {
        ok: health.ok,
        providers: health.providers,
        version: health.version,
      })
    }

    const parsed = parseCheckBody(body)
    if (!parsed.ok) {
      return json(400, { error: "invalid_request", message: parsed.message })
    }
    const started = now()
    const result = await lookup.check(parsed.domains)
    if (result.status !== "ok") return json(400, { error: "invalid_request" })
    const response: DomainSearchCheckResponse = {
      checkedAt: result.checkedAt,
      requestId: parsed.requestId,
      results: result.results,
    }
    log(
      `POST ${route} 200 ${parsed.domains.length} name(s) in ${now() - started} ms`,
    )
    return json(200, response)
  }
}
