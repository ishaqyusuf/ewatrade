import { normalizeStoreLink } from "@ewatrade/utils/store-link"

/**
 * Domain-first signup: marketing sends `/signup?domain=<name>&intent=<token>`.
 * Before the account exists there is no server draft, so the pair is kept in
 * this browser (it survives the code step, reloads and the switch to /setup).
 * Once signed in, `/setup` claims the token (`domainIntent.claim`); from then
 * on the server's intent is the durable record and this copy only names the
 * domain in the frame until setup finishes.
 */
export type DomainIntentCarry = {
  domain: string
  token: string
  /** Set once `/setup` has tried the claim (success or quiet failure). */
  claimed?: boolean
  savedAt: number
}

export const DOMAIN_INTENT_STORAGE_KEY = "ewatrade.signup.domainIntent"
/** Unclaimed tokens expire after 30 days on the server; match it here. */
const MAX_AGE_MS = 30 * 86_400_000

const DOMAIN =
  /^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com\.ng|com)$/
const TOKEN = /^[A-Za-z0-9_-]{16,128}$/

export function normalizeIntentDomain(value: string | null | undefined) {
  const domain = (value ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "")
  return DOMAIN.test(domain) ? domain : null
}

export function isIntentToken(value: string | null | undefined) {
  return TOKEN.test(value ?? "")
}

/** `?domain=&intent=` → a carry, or null when either is missing or malformed. */
export function domainIntentFromSearch(
  search: string | URLSearchParams,
  now = Date.now(),
): DomainIntentCarry | null {
  const params =
    typeof search === "string" ? new URLSearchParams(search) : search
  const domain = normalizeIntentDomain(params.get("domain"))
  const token = params.get("intent")?.trim() ?? ""
  if (!domain || !isIntentToken(token)) return null
  return { domain, token, savedAt: now }
}

/** `mamaputkitchen.com.ng` → `mamaputkitchen` (same rules as the store link field). */
export function storeLinkFromDomain(domain: string) {
  const label = normalizeIntentDomain(domain)?.split(".")[0] ?? ""
  return normalizeStoreLink(label)
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">

function storage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage
  } catch {
    return null
  }
}

export function readDomainIntentCarry(
  store: StorageLike | null = storage(),
  now = Date.now(),
): DomainIntentCarry | null {
  try {
    const raw = store?.getItem(DOMAIN_INTENT_STORAGE_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<DomainIntentCarry>
    const domain = normalizeIntentDomain(value.domain)
    if (
      !domain ||
      !isIntentToken(value.token) ||
      typeof value.savedAt !== "number" ||
      now - value.savedAt > MAX_AGE_MS
    ) {
      store?.removeItem(DOMAIN_INTENT_STORAGE_KEY)
      return null
    }
    return {
      domain,
      token: value.token as string,
      savedAt: value.savedAt,
      ...(value.claimed ? { claimed: true } : {}),
    }
  } catch {
    return null
  }
}

export function writeDomainIntentCarry(
  carry: DomainIntentCarry,
  store: StorageLike | null = storage(),
) {
  try {
    store?.setItem(DOMAIN_INTENT_STORAGE_KEY, JSON.stringify(carry))
  } catch {
    // Private mode or full storage: the URL still carries it for this page.
  }
}

export function clearDomainIntentCarry(store: StorageLike | null = storage()) {
  try {
    store?.removeItem(DOMAIN_INTENT_STORAGE_KEY)
  } catch {
    // Nothing to clear.
  }
}

/**
 * On `/signup`: a fresh `?domain=&intent=` replaces any older carry; without
 * one, the saved carry (reload, back from the code step) is used.
 */
export function resolveDomainIntentCarry(
  search: string,
  store: StorageLike | null = storage(),
  now = Date.now(),
) {
  const fromUrl = domainIntentFromSearch(search, now)
  if (fromUrl) {
    const saved = readDomainIntentCarry(store, now)
    const carry =
      saved && saved.token === fromUrl.token
        ? { ...fromUrl, savedAt: saved.savedAt }
        : fromUrl
    writeDomainIntentCarry(carry, store)
    return carry
  }
  return readDomainIntentCarry(store, now)
}
