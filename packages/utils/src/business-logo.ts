import { BUSINESS_TYPES, BUSINESS_TYPE_GROUPS } from "./business-types"

/** Shared business logo vocabulary (API, dashboard, storefront). */

export const BUSINESS_LOGO_IDEAS_PER_RUN = 3
export const BUSINESS_LOGO_MONTHLY_RUNS = 10
/** Raw upload cap; the API stays under the hosted request body limit. */
export const BUSINESS_LOGO_UPLOAD_MAX_BYTES = 4 * 1024 * 1024
export const BUSINESS_LOGO_UPLOAD_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const
export type BusinessLogoUploadType = (typeof BUSINESS_LOGO_UPLOAD_TYPES)[number]

export const BUSINESS_LOGO_STYLES = [
  { key: "symbol", label: "Symbol and name" },
  { key: "initials", label: "Initials" },
  { key: "badge", label: "Badge" },
  { key: "text", label: "Name only" },
] as const
export type BusinessLogoStyle = (typeof BUSINESS_LOGO_STYLES)[number]["key"]

/**
 * Every logo is stored as this fixed set of files. Names are part of public
 * URLs (`/api/brand/logos/<logoId>/<name>`), so never rename one.
 */
export const BUSINESS_LOGO_ASSETS = [
  { name: "logo.png", contentType: "image/png", purpose: "full" },
  {
    name: "mark-512.png",
    contentType: "image/png",
    purpose: "mark",
    size: 512,
  },
  {
    name: "mark-192.png",
    contentType: "image/png",
    purpose: "mark",
    size: 192,
  },
  {
    name: "apple-touch-icon.png",
    contentType: "image/png",
    purpose: "apple",
    size: 180,
  },
  {
    name: "favicon-48.png",
    contentType: "image/png",
    purpose: "favicon",
    size: 48,
  },
  {
    name: "favicon-32.png",
    contentType: "image/png",
    purpose: "favicon",
    size: 32,
  },
  { name: "favicon.ico", contentType: "image/x-icon", purpose: "ico" },
] as const
export type BusinessLogoAssetName =
  (typeof BUSINESS_LOGO_ASSETS)[number]["name"]

export function isBusinessLogoAssetName(
  value: string,
): value is BusinessLogoAssetName {
  return BUSINESS_LOGO_ASSETS.some((asset) => asset.name === value)
}

export type BusinessLogoLayout = "mark" | "wordmark"

/** Wide artwork (usually including the name) becomes a wordmark. */
export const BUSINESS_LOGO_WORDMARK_ASPECT = 1.6

export function businessLogoLayoutFor(width: number, height: number) {
  return width / Math.max(1, height) >= BUSINESS_LOGO_WORDMARK_ASPECT
    ? ("wordmark" as const)
    : ("mark" as const)
}

const LOGO_ID = /^[a-z0-9]{8,40}$/

export function isBusinessLogoId(value: string) {
  return LOGO_ID.test(value)
}

/** Same-origin path; storefront and dashboard proxy it to the API. */
export function businessLogoAssetPath(
  logoId: string,
  asset: BusinessLogoAssetName,
) {
  if (!isBusinessLogoId(logoId)) throw new Error("Invalid logo id.")
  return `/api/brand/logos/${logoId}/${asset}`
}

/**
 * Square mark path for a business's live logo, or null. Only an ACTIVE logo
 * counts: a pointer to any other state (or a malformed id) shows the fallback.
 */
export function activeBusinessLogoMarkPath(
  logo: { id: string; state: string } | null | undefined,
): string | null {
  if (!logo || logo.state !== "ACTIVE" || !isBusinessLogoId(logo.id))
    return null
  return businessLogoAssetPath(logo.id, "mark-192.png")
}

/**
 * Absolute URL for a same-origin logo path on another client (the mobile app
 * talks to the API origin directly). Rejects anything that is not a logo path.
 */
export function resolveBusinessLogoUrl(
  path: string | null | undefined,
  origin: string,
): string | null {
  if (!path || !/^\/api\/brand\/logos\/[^/?#]+\/[^/?#]+$/.test(path))
    return null
  const base = origin.trim().replace(/\/+$/, "")
  if (!/^https?:\/\/[^/?#]+(\/[^?#]*)?$/i.test(base)) return null
  return `${base}${path}`
}

/** Owner-only preview for logos that are not live yet. */
export function businessLogoPreviewPath(
  logoId: string,
  asset: BusinessLogoAssetName,
) {
  return `${businessLogoAssetPath(logoId, asset)}?preview=1`
}

/** Public logo shape carried to the dashboard and storefront templates. */
export type PublicBusinessLogo = {
  id: string
  layout: BusinessLogoLayout
  width: number
  height: number
  /** Full logo, transparent background. */
  src: string
  /** Square mark (lettermark for wordmarks). */
  markSrc: string
  appleTouchIconSrc: string
  faviconSrc: string
  faviconIcoSrc: string
}

export function publicBusinessLogo(logo: {
  id: string
  layout: string
  width: number
  height: number
}): PublicBusinessLogo {
  return {
    id: logo.id,
    layout: logo.layout === "wordmark" ? "wordmark" : "mark",
    width: logo.width,
    height: logo.height,
    src: businessLogoAssetPath(logo.id, "logo.png"),
    markSrc: businessLogoAssetPath(logo.id, "mark-192.png"),
    appleTouchIconSrc: businessLogoAssetPath(logo.id, "apple-touch-icon.png"),
    faviconSrc: businessLogoAssetPath(logo.id, "favicon-32.png"),
    faviconIcoSrc: businessLogoAssetPath(logo.id, "favicon.ico"),
  }
}

export function businessInitials(name: string) {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
  const initials =
    words.length >= 2
      ? `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? ""}`
      : (words[0]?.slice(0, 2) ?? "")
  return initials.toUpperCase() || "?"
}

// --- colours ---------------------------------------------------------------

export type BusinessLogoPalette = {
  key: string
  name: string
  /** [main, accent] as #RRGGBB. */
  colors: [string, string]
}

const HEX = /^#[0-9a-f]{6}$/

export function normalizeLogoHex(value: string) {
  const trimmed = value.trim().toLowerCase()
  const short = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(trimmed)
  const hex = short
    ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`
    : trimmed.startsWith("#")
      ? trimmed
      : `#${trimmed}`
  return HEX.test(hex) ? hex : null
}

type GroupKey = (typeof BUSINESS_TYPE_GROUPS)[number]["key"]

const GROUP_PALETTES: Record<GroupKey | "default", BusinessLogoPalette[]> = {
  food: [
    { key: "spice", name: "Spice", colors: ["#b5401f", "#f2b33d"] },
    { key: "fresh-mint", name: "Fresh mint", colors: ["#1f7a5a", "#f6c453"] },
    { key: "cocoa", name: "Cocoa", colors: ["#5a3424", "#e98a3c"] },
  ],
  farm: [
    { key: "field-green", name: "Field green", colors: ["#2f6b3a", "#e8b83d"] },
    { key: "harvest", name: "Harvest", colors: ["#a8481f", "#f2c14e"] },
    { key: "fresh", name: "Fresh", colors: ["#2e7d6b", "#9ccb5b"] },
  ],
  style: [
    { key: "plum", name: "Plum", colors: ["#5b2a6e", "#e7a8c3"] },
    { key: "rose-gold", name: "Rose gold", colors: ["#9c4a5c", "#e8c39e"] },
    { key: "noir", name: "Noir", colors: ["#1b1b1f", "#c9a45c"] },
  ],
  tech: [
    { key: "electric", name: "Electric", colors: ["#1f4fd1", "#36c2f2"] },
    { key: "graphite", name: "Graphite", colors: ["#22272e", "#4fd1a5"] },
    { key: "signal", name: "Signal", colors: ["#3b2fb5", "#f25f5c"] },
  ],
  repair: [
    { key: "workshop", name: "Workshop", colors: ["#1e2d3d", "#f29f05"] },
    { key: "engine-red", name: "Engine red", colors: ["#b3261e", "#2b2b2b"] },
    { key: "steel", name: "Steel", colors: ["#33495e", "#9fb3c8"] },
  ],
  build: [
    { key: "brick", name: "Brick", colors: ["#9a3b26", "#d9a066"] },
    { key: "timber", name: "Timber", colors: ["#6b4a2b", "#e1b866"] },
    { key: "blueprint", name: "Blueprint", colors: ["#1d3f73", "#f2a541"] },
  ],
  health: [
    { key: "care", name: "Care", colors: ["#0f7b6c", "#7fd1c2"] },
    { key: "clinic-blue", name: "Clinic blue", colors: ["#1b5fa8", "#6cc3e8"] },
    { key: "calm", name: "Calm", colors: ["#2d6a4f", "#b7e4c7"] },
  ],
  services: [
    { key: "clean", name: "Clean", colors: ["#1769aa", "#7ec8e3"] },
    { key: "trust", name: "Trust", colors: ["#253858", "#36b37e"] },
    { key: "bright", name: "Bright", colors: ["#6a3fc1", "#f7b538"] },
  ],
  trade: [
    { key: "market", name: "Market", colors: ["#c2410c", "#155e75"] },
    { key: "royal", name: "Royal", colors: ["#283593", "#fbc02d"] },
    { key: "evergreen", name: "Evergreen", colors: ["#14532d", "#f59e0b"] },
  ],
  default: [
    { key: "midnight", name: "Midnight", colors: ["#151b28", "#2747b4"] },
    { key: "evergreen", name: "Evergreen", colors: ["#14532d", "#f59e0b"] },
    { key: "market", name: "Market", colors: ["#c2410c", "#155e75"] },
  ],
}

/** The business type group from onboarding keys (first known type wins). */
export function businessLogoGroupFor(typeKeys: readonly string[] | null) {
  for (const key of typeKeys ?? []) {
    const type = BUSINESS_TYPES.find((candidate) => candidate.key === key)
    if (type) {
      const group = BUSINESS_TYPE_GROUPS.find((g) => g.key === type.group)
      if (group) return { key: group.key, label: group.label }
    }
  }
  return null
}

/** Recommended palettes for the business type; the first is "Let AI choose". */
export function recommendedLogoPalettes(groupKey: string | null) {
  return (
    GROUP_PALETTES[(groupKey ?? "default") as GroupKey] ??
    GROUP_PALETTES.default
  ).map((palette) => ({
    ...palette,
    colors: [...palette.colors] as [string, string],
  }))
}

/** WCAG relative luminance of #RRGGBB. */
export function logoColorLuminance(hex: string) {
  const value = normalizeLogoHex(hex)
  if (!value) return 1
  const channel = (index: number) => {
    const c = Number.parseInt(value.slice(index, index + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

/** Text colour (#ffffff or #151b28) that reads on a solid background. */
export function readableOnLogoColor(hex: string) {
  return logoColorLuminance(hex) > 0.4 ? "#151b28" : "#ffffff"
}
