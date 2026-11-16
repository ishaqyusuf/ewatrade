import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto"
import { ConnectedBankingDomainError } from "@ewatrade/db/connected-banking"
import type { ConnectedBankingTransactionPage } from "@ewatrade/payments/connected-banking"
import { z } from "zod"

const DAY_MS = 86_400_000
const WINDOW_MS = 30 * DAY_MS
const CURSOR_TTL_MS = 15 * 60_000
const MAX_PAGES = 10
export const CONNECTED_BANKING_ACTIVITY_PAGE_SIZE = 25
export const CONNECTED_BANKING_ACTIVITY_CURSOR_MAX = 512

const activityCursor = z
  .object({
    toMs: z.number().int().positive(),
    page: z.number().int().min(2).max(MAX_PAGES),
    providerCursor: z.string().min(1).max(256),
  })
  .strict()

type ActivityScope = {
  tenantId: string
  connectionId: string
  connectionVersion: number
}

type ActivityWindow = {
  from: Date
  to: Date
  page: number
  providerCursor: string | null
}

// Local-only API processes without an auth secret can still paginate within
// the running process. Hosted instances use their shared auth signing secret.
const localCursorKey = randomBytes(32)

function sign(scope: ActivityScope, payload: string) {
  const secret = (
    process.env.BETTER_AUTH_SECRET ?? process.env.AUTH_SECRET
  )?.trim()
  const key =
    secret || (process.env.APP_ENV === "local" ? localCursorKey : null)
  if (!key)
    throw new ConnectedBankingDomainError(
      "VAULT_UNAVAILABLE",
      "Bank activity is unavailable on this server.",
    )
  return createHmac("sha256", key)
    .update(
      JSON.stringify([
        "ewatrade:connected-banking:activity:v1",
        scope.tenantId,
        scope.connectionId,
        scope.connectionVersion,
        payload,
      ]),
    )
    .digest()
}

function invalidCursor() {
  return new ConnectedBankingDomainError(
    "BAD_REQUEST",
    "This page expired or is no longer available. Reload transactions.",
  )
}

export function readActivityWindow(
  scope: ActivityScope,
  cursor: string | undefined,
  now: Date,
): ActivityWindow {
  const nowMs = now.getTime()
  if (cursor === undefined)
    return {
      from: new Date(nowMs - WINDOW_MS),
      to: now,
      page: 1,
      providerCursor: null,
    }

  if (cursor.length > CONNECTED_BANKING_ACTIVITY_CURSOR_MAX)
    throw invalidCursor()
  const match = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/.exec(cursor)
  const payload = match?.[1]
  const signature = match?.[2]
  if (!payload || !signature) throw invalidCursor()
  const received = Buffer.from(signature, "base64url")
  if (
    received.toString("base64url") !== signature ||
    !timingSafeEqual(received, sign(scope, payload))
  )
    throw invalidCursor()

  let data: unknown
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))
  } catch {
    throw invalidCursor()
  }
  const parsed = activityCursor.safeParse(data)
  if (
    !parsed.success ||
    parsed.data.toMs > nowMs ||
    nowMs - parsed.data.toMs > CURSOR_TTL_MS
  )
    throw invalidCursor()

  const { toMs, page, providerCursor } = parsed.data
  return {
    from: new Date(toMs - WINDOW_MS),
    to: new Date(toMs),
    page,
    providerCursor,
  }
}

export function nextActivityCursor(
  scope: ActivityScope,
  window: ActivityWindow,
  providerCursor: string | null,
) {
  if (!providerCursor || window.page >= MAX_PAGES) return null
  const next = {
    toMs: window.to.getTime(),
    page: window.page + 1,
    providerCursor,
  }
  if (!activityCursor.safeParse(next).success) return null
  const payload = Buffer.from(JSON.stringify(next)).toString("base64url")
  const token = `${payload}.${sign(scope, payload).toString("base64url")}`
  return token.length <= CONNECTED_BANKING_ACTIVITY_CURSOR_MAX ? token : null
}

export function projectActivityPage(
  connectionId: string,
  window: ActivityWindow,
  page: ConnectedBankingTransactionPage,
) {
  if (page.transactions.length > CONNECTED_BANKING_ACTIVITY_PAGE_SIZE)
    throw new Error("Invalid bank activity page.")
  return page.transactions
    .filter(
      (row) => row.occurredAt >= window.from && row.occurredAt <= window.to,
    )
    .map((row) => {
      if (
        row.currencyCode !== "NGN" ||
        (row.direction !== "CREDIT" && row.direction !== "DEBIT") ||
        typeof row.amountMinor !== "bigint" ||
        row.amountMinor <= 0n ||
        !row.providerTransactionId
      )
        throw new Error("Invalid bank activity entry.")
      return {
        id: createHash("sha256")
          .update(JSON.stringify([connectionId, row.providerTransactionId]))
          .digest("base64url"),
        direction: row.direction,
        amountMinor: row.amountMinor.toString(),
        occurredAt: row.occurredAt,
        narration:
          row.narration
            ?.replace(/[\p{Cc}\p{Cf}]/gu, " ")
            .replace(/\d{10,}/g, "••••")
            .trim()
            .slice(0, 160) || null,
      }
    })
}
