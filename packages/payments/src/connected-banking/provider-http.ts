/**
 * Shared transport and parsing helpers for connected banking adapters.
 * Server-only. Nothing here logs, and nothing here retries.
 */
import { randomBytes } from "node:crypto"
import {
  ConnectedBankingError,
  type ConnectedBankingErrorOutcome,
  type ConnectedBankingProviderId,
} from "./types"

export const DEFAULT_TIMEOUT_MS = 20_000
/** BigInt constants (the shared tsconfig targets ES2017, so no `0n` literals). */
export const ZERO = BigInt(0)
const HUNDRED = BigInt(100)
export const MAX_PAGE_SIZE = 100

export type Json = Record<string, unknown>

export const fail = (
  provider: ConnectedBankingProviderId,
  outcome: ConnectedBankingErrorOutcome,
  operation: string,
  code?: string,
): never => {
  throw new ConnectedBankingError(provider, outcome, operation, code)
}

/** HTTP statuses after which the provider may still have acted. */
export const isAmbiguousStatus = (status: number) =>
  status >= 500 || [408, 409, 425, 429].includes(status)

/**
 * Sends one request with a bounded timeout and no redirects. Returns null when
 * the provider could not be reached or the body could not be read, so callers
 * map it to UNKNOWN without echoing transport errors.
 */
export async function send(input: {
  fetch: typeof fetch
  url: string
  method: "GET" | "POST"
  headers: Record<string, string>
  body?: string
  timeoutMs: number
}): Promise<{ status: number; text: string } | null> {
  try {
    const response = await input.fetch(input.url, {
      method: input.method,
      headers: input.headers,
      ...(input.body === undefined ? {} : { body: input.body }),
      signal: AbortSignal.timeout(input.timeoutMs),
      redirect: "error",
    })
    return { status: response.status, text: await response.text() }
  } catch {
    return null
  }
}

/**
 * Parses JSON keeping every number as its exact source text (a string), so
 * provider amounts are never rounded through binary floating point.
 */
export function parseExactJson(text: string): unknown {
  const out: string[] = []
  let i = 0
  while (i < text.length) {
    const c = text[i] as string
    if (c === '"') {
      let j = i + 1
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1
      out.push(text.slice(i, j + 1))
      i = j + 1
    } else if (c === "-" || (c >= "0" && c <= "9")) {
      let j = i + 1
      while (j < text.length && /[0-9eE.+-]/.test(text[j] as string)) j++
      out.push(`"${text.slice(i, j)}"`)
      i = j
    } else {
      out.push(c)
      i++
    }
  }
  return JSON.parse(out.join(""))
}

export const object = (value: unknown): Json => {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid provider object")
  return value as Json
}

/** Case-insensitive field read (Kuda mixes `Data`/`data`, `Status`/`status`). */
export const field = (row: Json, name: string): unknown => {
  if (name in row) return row[name]
  const lower = name.toLowerCase()
  for (const key of Object.keys(row))
    if (key.toLowerCase() === lower) return row[key]
  return undefined
}

export const text = (value: unknown): string => {
  if (typeof value !== "string" || !value.trim())
    throw new Error("Invalid provider string")
  return value.trim()
}

export const optionalText = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null

/** Provider booleans arrive as JSON booleans (never numbers). */
export const isTrue = (value: unknown) => value === true || value === "true"

/** Exact decimal naira (e.g. "1234.5", "0.01") to integer kobo. */
export function koboFromNaira(value: unknown): bigint {
  const raw = typeof value === "string" ? value.trim() : ""
  const match = /^(-?)(\d{1,18})(?:\.(\d{1,12}))?$/.exec(raw)
  if (!match) throw new Error("Invalid provider amount")
  const fraction = (match[3] ?? "").replace(/0+$/, "")
  if (fraction.length > 2) throw new Error("Sub-kobo provider amount")
  const kobo =
    BigInt(match[2] as string) * HUNDRED + BigInt(fraction.padEnd(2, "0"))
  return match[1] ? -kobo : kobo
}

/** Integer kobo that may be rendered with a zero fraction (e.g. "800000.00"). */
export function koboFromKobo(value: unknown): bigint {
  const raw = typeof value === "string" ? value.trim() : ""
  const match = /^(-?)(\d{1,20})(?:\.0{1,12})?$/.exec(raw)
  if (!match) throw new Error("Invalid provider amount")
  const kobo = BigInt(match[2] as string)
  return match[1] ? -kobo : kobo
}

/** Integer kobo to an exact two-decimal naira literal ("1234.50"). */
export function nairaFromKobo(kobo: bigint): string {
  if (kobo < ZERO) throw new Error("Negative amount")
  return `${kobo / HUNDRED}.${(kobo % HUNDRED).toString().padStart(2, "0")}`
}

/** Provider timestamps; zone-less values are read in the given offset. */
export function providerDate(value: unknown, defaultOffset: string): Date {
  const raw = text(value)
  const match =
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})?$/.exec(
      raw,
    )
  if (!match) throw new Error("Invalid provider date")
  const millis = (match[3] ?? "").padEnd(3, "0").slice(0, 3)
  const zone = match[4]
    ? match[4] === "Z"
      ? "Z"
      : match[4].replace(/^([+-]\d{2}):?(\d{2})$/, "$1:$2")
    : defaultOffset
  const date = new Date(`${match[1]}T${match[2]}.${millis}${zone}`)
  if (Number.isNaN(date.getTime())) throw new Error("Invalid provider date")
  return date
}

/** Short random request id for read calls (writes reuse the caller reference). */
export const readReference = (prefix: string) =>
  `${prefix}${randomBytes(8).toString("hex")}`

/** Short, safe audit form of a provider status/code. */
export const auditStatus = (value: string) =>
  value.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 64) || "UNKNOWN"

export const clampPageSize = (pageSize: number) =>
  Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Number.isFinite(pageSize) ? Math.floor(pageSize) : 1),
  )

type Cursor = { page: number; from: number; to: number; size: number }

export function encodeCursor(cursor: Cursor) {
  return Buffer.from(
    JSON.stringify({
      v: 1,
      p: cursor.page,
      f: cursor.from,
      t: cursor.to,
      s: cursor.size,
    }),
  ).toString("base64url")
}

/** Decodes a cursor and refuses one minted for a different query. */
export function decodeCursor(
  cursor: string | null,
  query: Omit<Cursor, "page">,
  firstPage: number,
): number {
  if (cursor === null) return firstPage
  let parsed: Json
  try {
    parsed = object(JSON.parse(Buffer.from(cursor, "base64url").toString()))
  } catch {
    throw new Error("This transaction cursor is not valid.")
  }
  if (
    parsed.v !== 1 ||
    !Number.isSafeInteger(parsed.p) ||
    (parsed.p as number) < firstPage ||
    parsed.f !== query.from ||
    parsed.t !== query.to ||
    parsed.s !== query.size
  )
    throw new Error("This transaction cursor belongs to a different query.")
  return parsed.p as number
}

export function validateWindow(from: Date, to: Date) {
  if (
    !(from instanceof Date) ||
    !(to instanceof Date) ||
    Number.isNaN(from.getTime()) ||
    Number.isNaN(to.getTime()) ||
    from.getTime() > to.getTime()
  )
    throw new Error("Enter a valid transaction date range.")
}

export const isAccountNumber = (value: string) => /^\d{10}$/.test(value)
export const isBankCode = (value: string) => /^\d{3,9}$/.test(value)
