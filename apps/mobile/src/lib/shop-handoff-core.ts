import { shoppingCodeTokenFromUrl } from "./shopping-code-link"

/**
 * First-launch shop handoff (deferred deep link), pure part. The app was
 * installed from a shop-code web page; this finds that shop. It never opens
 * anything: the caller shows "Continue at <Shop>?" (or the shop) and decides.
 * Native reads (Install Referrer, clipboard, device) are injected so this is
 * testable; `shop-handoff.ts` wires the real ones.
 */

export type ShopHandoffSignals = {
  platform: "ios" | "android" | "other"
  osVersion?: string | null
  language?: string | null
  timeZone?: string | null
  screen?: { width: number; height: number } | null
}

/** What `shop.resolve` and the handoff claims return. */
export type HandoffShop = {
  token: string
  business: {
    id: string
    name: string
    slug: string
    currencyCode: string
    logoPath: string | null
  }
  experiences: {
    inStore: boolean
    online: { storefrontUrl: string } | null
  }
}

export type ShopHandoffCandidate = { handoffId: string; shop: HandoffShop }

/** The four `shop.handoff.*` calls (adapt the tRPC client to this). */
export type ShopHandoffApi = {
  claimReferrer(input: { referrer: string }): Promise<{ shop: HandoffShop }>
  claimClipboard(input: { text: string }): Promise<{ shop: HandoffShop }>
  match(input: {
    signals: ShopHandoffSignals
  }): Promise<{ candidates: ShopHandoffCandidate[] }>
  confirm(input: {
    handoffId: string
    signals: ShopHandoffSignals
  }): Promise<{ shop: HandoffShop }>
}

export type ShopHandoffDevice = {
  platform: "ios" | "android" | "other"
  /** Already checked on this install? */
  wasChecked(): boolean
  markChecked(): void
  /** Android only: the Play Install Referrer string, or null. */
  readInstallReferrer(): Promise<string | null>
  /** iOS: whether the clipboard has text (no paste alert). */
  clipboardHasText(): Promise<boolean>
  signals(): ShopHandoffSignals
}

export type ShopHandoffCheck =
  /** Exact (Android Install Referrer): this is the shop. Still let the shopper continue. */
  | { kind: "shop"; via: "referrer"; shop: HandoffShop }
  /** Fingerprint: 1–3 shops; ask "Continue at <Shop>?" then call `confirmShopHandoffCandidate`. */
  | {
      kind: "candidates"
      candidates: ShopHandoffCandidate[]
      pasteOffered: boolean
    }
  /**
   * Nothing found. `pasteOffered` (iOS): show the native paste button
   * (`ClipboardPasteButton`, no "Allow paste?" alert) and pass its text to
   * `claimPastedShopHandoff`. Always offer "Scan the shop's code".
   */
  | { kind: "none"; pasteOffered: boolean; alreadyChecked: boolean }

const CODE = /\bEWA-?([0-9A-HJKMNP-TV-Z]{4})-?([0-9A-HJKMNP-TV-Z]{4})\b/i
const REFERRER_TOKEN = /^[A-Za-z0-9_-]{43}$/

/** `EWA-XXXX-XXXX` inside pasted text (any case, dashes optional), or null. */
export function parseHandoffCode(text: string | null | undefined) {
  const match = text?.match(CODE)
  return match ? `EWA-${match[1]}-${match[2]}`.toUpperCase() : null
}

/** True when a Play Install Referrer string carries an EwaTrade handoff. */
export function referrerHasHandoff(referrer: string | null | undefined) {
  if (!referrer) return false
  try {
    const value = referrer.includes("=")
      ? referrer
      : decodeURIComponent(referrer)
    const token = new URLSearchParams(value).get("ewa_handoff")
    return Boolean(token && REFERRER_TOKEN.test(token))
  } catch {
    return false
  }
}

async function quietly<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run()
  } catch {
    return null
  }
}

/**
 * Call once from the splash on startup. Runs only on the first launch of this
 * install (later calls return `none` with `alreadyChecked`). Network or
 * server errors fall through to `none`: the scan fallback always works.
 */
export async function checkFirstLaunchShopHandoff(
  api: ShopHandoffApi,
  device: ShopHandoffDevice,
): Promise<ShopHandoffCheck> {
  if (device.wasChecked())
    return { kind: "none", pasteOffered: false, alreadyChecked: true }
  device.markChecked()
  if (device.platform === "android") {
    const referrer = await quietly(() => device.readInstallReferrer())
    if (referrer && referrerHasHandoff(referrer)) {
      const claimed = await quietly(() => api.claimReferrer({ referrer }))
      if (claimed) return { kind: "shop", via: "referrer", shop: claimed.shop }
    }
  }
  const pasteOffered =
    device.platform === "ios" &&
    (await quietly(() => device.clipboardHasText())) === true
  const matched = await quietly(() => api.match({ signals: device.signals() }))
  if (matched?.candidates.length)
    return {
      kind: "candidates",
      candidates: matched.candidates.slice(0, 3),
      pasteOffered,
    }
  return { kind: "none", pasteOffered, alreadyChecked: false }
}

/** The shopper tapped "Continue at <Shop>" on a fingerprint candidate. */
export function confirmShopHandoffCandidate(
  api: ShopHandoffApi,
  device: Pick<ShopHandoffDevice, "signals">,
  handoffId: string,
) {
  return api.confirm({ handoffId, signals: device.signals() })
}

export type PastedShopHandoff =
  | { kind: "shop"; via: "clipboard"; shop: HandoffShop }
  /** No live handoff, but the text is a shop link: resolve this token like a scan. */
  | { kind: "token"; token: string }
  | { kind: "none" }

/**
 * Text from the iOS paste button (or any paste): a handoff code claims the
 * shop; otherwise a shop link falls back to its token. Never throws.
 */
export async function claimPastedShopHandoff(
  api: Pick<ShopHandoffApi, "claimClipboard">,
  text: string | null | undefined,
  chatHost?: string,
): Promise<PastedShopHandoff> {
  const value = text?.trim() ?? ""
  if (parseHandoffCode(value)) {
    const claimed = await quietly(() =>
      api.claimClipboard({ text: value.slice(0, 2048) }),
    )
    if (claimed) return { kind: "shop", via: "clipboard", shop: claimed.shop }
  }
  const link = value.split(/\s+/).find((part) => part.includes("/s/"))
  const token = link
    ? shoppingCodeTokenFromUrl(link.split(/[?#]/)[0] ?? link, chatHost)
    : null
  return token ? { kind: "token", token } : { kind: "none" }
}

/** Signals in the same shape the web sends (hashed server-side). */
export function buildShopHandoffSignals(input: {
  os: string
  osVersion: string | number | null | undefined
  locale: string | null | undefined
  timeZone: string | null | undefined
  screen: { width: number; height: number } | null | undefined
}): ShopHandoffSignals {
  const platform =
    input.os === "ios" || input.os === "android" ? input.os : "other"
  const version =
    input.osVersion === null || input.osVersion === undefined
      ? null
      : (String(input.osVersion).match(/^\d{1,3}/)?.[0] ?? null)
  return {
    platform,
    osVersion: version,
    language: input.locale ?? null,
    timeZone: input.timeZone ?? null,
    screen: input.screen
      ? {
          width: Math.round(input.screen.width),
          height: Math.round(input.screen.height),
        }
      : null,
  }
}
