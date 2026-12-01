import { createHash } from "node:crypto"

/**
 * Process-local hint from a session token to the user it belongs to, so the
 * legal and Tenant scope reads can start beside the session read instead of
 * after it.
 *
 * It never authorizes anything:
 * - A session row's user never changes, so the hint cannot go stale while the
 *   session exists.
 * - Every request still reads the session, privacy, legal and membership facts
 *   fresh from the database. The hint only moves those reads earlier.
 * - Early results are used only when the freshly validated session belongs to
 *   the hinted user; otherwise they are dropped and the normal reads run.
 * - Revocation (signed out, expired, closing account, removed membership) is
 *   seen on the very next request, because nothing here skips a read.
 * - QA-derived sessions are never hinted: their scope depends on the proof.
 * Keys are SHA-256 digests, never raw tokens. The map is bounded and
 * least-recently-used entries fall out first.
 */
const MAX_HINTS = 5_000
const hints = new Map<string, string>()

function key(token: string) {
  return createHash("sha256").update(token).digest("base64url")
}

export function readSessionUserHint(token: string | null | undefined) {
  if (!token) return undefined
  const k = key(token)
  const userId = hints.get(k)
  if (userId === undefined) return undefined
  hints.delete(k)
  hints.set(k, userId)
  return userId
}

export function rememberSessionUser(
  tokens: (string | null | undefined)[],
  userId: string,
) {
  for (const token of tokens) {
    if (!token || token.startsWith("qas_")) continue
    const k = key(token)
    hints.delete(k)
    hints.set(k, userId)
    if (hints.size > MAX_HINTS) {
      const oldest = hints.keys().next().value
      if (oldest !== undefined) hints.delete(oldest)
    }
  }
}

/** The unsigned token part of a signed Better Auth session cookie, if any. */
export function sessionCookieToken(cookies: Map<string, string>) {
  for (const [name, value] of cookies) {
    if (!name.endsWith("session_token")) continue
    const decoded = (() => {
      try {
        return decodeURIComponent(value)
      } catch {
        return value
      }
    })()
    const dot = decoded.lastIndexOf(".")
    return dot > 0 ? decoded.slice(0, dot) : null
  }
  return null
}

/** Test-only reset. */
export function clearSessionUserHints() {
  hints.clear()
}
