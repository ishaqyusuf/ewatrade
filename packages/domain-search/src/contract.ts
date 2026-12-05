// Shared HTTP contract for the domain search service.
// Node/Vercel-safe: only Web Crypto and plain types (no Bun-only APIs).
import type { DomainAvailability, DomainProviderName } from "@ewatrade/domains"

export type { DomainAvailability, DomainProviderName }

export const DOMAIN_SEARCH_DEFAULT_PORT = 4610
export const DOMAIN_SEARCH_MAX_DOMAINS = 6
export const DOMAIN_SEARCH_MAX_SKEW_MS = 60_000
export const DOMAIN_SEARCH_TIMESTAMP_HEADER = "x-ewatrade-timestamp"
export const DOMAIN_SEARCH_SIGNATURE_HEADER = "x-ewatrade-signature"

export const DOMAIN_SEARCH_PATHS = {
  check: "/v1/check",
  health: "/v1/health",
} as const

export type DomainSearchProviderStatus = "ready" | "unconfigured" | "failing"

export type DomainSearchHealth = {
  ok: true
  providers: Record<DomainProviderName, DomainSearchProviderStatus>
  version: string
}

export type DomainSearchCheckRequest = {
  domains: string[]
  requestId: string
}

export type DomainSearchResultError = {
  domain: string
  error: { code: DomainSearchErrorCode; message: string }
}

export type DomainSearchErrorCode =
  | "provider_error"
  | "provider_timeout"
  | "provider_unconfigured"

export type DomainSearchResult = DomainAvailability | DomainSearchResultError

export type DomainSearchCheckResponse = {
  checkedAt: string
  requestId: string
  results: DomainSearchResult[]
}

export type DomainSearchOfflineReason =
  | "unconfigured"
  | "timeout"
  | "unreachable"
  | "unauthorized"
  | "bad_response"

export type DomainSearchOffline = {
  reason: DomainSearchOfflineReason
  status: "offline"
}

export function isDomainSearchResultError(
  result: DomainSearchResult,
): result is DomainSearchResultError {
  return "error" in result
}

// ---- Signing -------------------------------------------------------------

export function domainSearchSigningPayload(params: {
  body: string
  method: string
  path: string
  timestamp: string | number
}) {
  return `${params.timestamp}.${params.method.toUpperCase()}.${params.path}.${params.body}`
}

function toHex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("")
}

async function hmacSha256Hex(secret: string, payload: string) {
  const encoder = new TextEncoder()
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { hash: "SHA-256", name: "HMAC" },
    false,
    ["sign"],
  )
  return toHex(
    await globalThis.crypto.subtle.sign("HMAC", key, encoder.encode(payload)),
  )
}

/** Returns the two request headers for a signed call. */
export async function signDomainSearchRequest(params: {
  body: string
  method: string
  now?: number
  path: string
  secret: string
}): Promise<Record<string, string>> {
  const timestamp = String(params.now ?? Date.now())
  const signature = await hmacSha256Hex(
    params.secret,
    domainSearchSigningPayload({ ...params, timestamp }),
  )
  return {
    [DOMAIN_SEARCH_SIGNATURE_HEADER]: signature,
    [DOMAIN_SEARCH_TIMESTAMP_HEADER]: timestamp,
  }
}

function timingSafeEqualHex(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let index = 0; index < a.length; index += 1) {
    diff |= a.charCodeAt(index) ^ b.charCodeAt(index)
  }
  return diff === 0
}

export type DomainSearchSignatureCheck =
  | { ok: true }
  | { ok: false; reason: "missing" | "skew" | "mismatch" }

export async function verifyDomainSearchSignature(params: {
  body: string
  maxSkewMs?: number
  method: string
  now?: number
  path: string
  secret: string
  signature: string | null | undefined
  timestamp: string | null | undefined
}): Promise<DomainSearchSignatureCheck> {
  const { signature, timestamp } = params
  if (!signature || !timestamp || !/^\d{1,16}$/.test(timestamp)) {
    return { ok: false, reason: "missing" }
  }
  const skew = Math.abs((params.now ?? Date.now()) - Number(timestamp))
  if (skew > (params.maxSkewMs ?? DOMAIN_SEARCH_MAX_SKEW_MS)) {
    return { ok: false, reason: "skew" }
  }
  const expected = await hmacSha256Hex(
    params.secret,
    domainSearchSigningPayload({ ...params, timestamp }),
  )
  return timingSafeEqualHex(expected, signature.toLowerCase())
    ? { ok: true }
    : { ok: false, reason: "mismatch" }
}
