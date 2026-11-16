/**
 * Pure webhook authenticity checks. They read no state, never log, and return
 * false (never throw) for any malformed input. Callers still re-read the
 * provider before acting: a valid notification is a refresh hint, not proof.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto"

const digest = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest()

/**
 * Monnify: `monnify-signature` is the lowercase hex HMAC-SHA512 of the exact
 * raw request body keyed with the merchant's client secret (the secret key).
 * Monnify sends it on production notifications only; sandbox notifications
 * carry no signature and must be confirmed by an API read instead.
 */
export function verifyMonnifyWebhookSignature(
  rawBody: string | Uint8Array,
  header: string | null | undefined,
  clientSecret: string,
): boolean {
  if (typeof header !== "string" || !clientSecret) return false
  const given = header.trim().toLowerCase()
  const expected = createHmac("sha512", clientSecret)
    .update(rawBody)
    .digest("hex")
  if (given.length !== expected.length || !/^[0-9a-f]+$/.test(given))
    return false
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected))
}

/**
 * Kuda Business: no signature is documented. Each notification carries two
 * custom headers set in Business API > Settings > Webhooks: `username` in
 * plain text and `password` Base64-encoded (only the password; this is not
 * HTTP Basic Auth). Compares both against the configured pair.
 */
export function verifyKudaWebhookCredentials(
  headers: {
    username: string | null | undefined
    password: string | null | undefined
  },
  expected: { username: string; password: string },
): boolean {
  if (
    typeof headers.username !== "string" ||
    typeof headers.password !== "string" ||
    !expected.username ||
    !expected.password
  )
    return false
  const encoded = headers.password.trim()
  if (
    !encoded ||
    encoded.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)
  )
    return false
  const password = Buffer.from(encoded, "base64")
  const usernameOk = timingSafeEqual(
    digest(headers.username),
    digest(expected.username),
  )
  const passwordOk = timingSafeEqual(
    digest(password),
    digest(expected.password),
  )
  return usernameOk && passwordOk
}
