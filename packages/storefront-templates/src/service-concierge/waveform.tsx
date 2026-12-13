import type { PublicCatalogItem } from "@ewatrade/storefront-contracts"
import { StorefrontArtwork } from "@ewatrade/storefront-runtime/primitives"
import type { CSSProperties } from "react"
import type { StorefrontComposition } from "../../../storefront-contracts/src/manifest"
import { onAccentColor, readableCanvasColors } from "../shared/theme"

export function waveformPalette(theme: StorefrontComposition["theme"]) {
  const accent =
    theme.accent.toLowerCase() === "#171717" ? "#005849" : theme.accent
  const { accentText, background } = readableCanvasColors({ ...theme, accent })
  return {
    "--sc-accent": accent,
    "--sc-accent-text": accentText,
    "--sc-on": onAccentColor(accent),
    "--sc-paper":
      theme.background.toLowerCase() === "#ffffff" ? "#fafbf6" : background,
  } as CSSProperties
}

const colors = [
  ["#dcfa95", "#004b43"],
  ["#fbc8b3", "#aa3531"],
  ["#d6ccfc", "#45348d"],
  ["#9fe4df", "#004945"],
  ["#ffdf8e", "#84382d"],
  ["#e4daff", "#4131a5"],
  ["#f7baba", "#c11a3b"],
]

// Precompute a single SVG path per pattern. The list and quote share a colour.
function bars(wide: boolean, phase: number) {
  const count = wide ? 106 : 21
  return Array.from({ length: count }, (_, i) => {
    const x = i / (count - 1)
    const h = wide
      ? (10 + 68 * Math.sin(x * 8 + phase + 0.45) ** 2) *
          (0.69 + 0.31 * Math.sin(x * 147 + phase)) +
        14 * Math.sin(Math.PI * x)
      : Math.abs(54 * Math.sin(x * 6 + phase) * Math.sin(Math.PI * x)) + 10
    return `M${Math.round(wide ? x * 598 : x * 152 + 13)} ${90 - Math.round(h)}v${2 * Math.round(h)}`
  }).join("")
}
const patterns = colors.map(([paper, ink], i) => ({
  paper,
  ink,
  wide: bars(true, i),
  small: bars(false, i),
}))

export function Waveform({
  index = 0,
  wide = false,
}: { index?: number; wide?: boolean }) {
  const pattern = patterns[Math.max(index, 0) % patterns.length] ?? patterns[0]
  if (!pattern) return null
  return (
    <svg
      className="sc-wave"
      aria-hidden="true"
      viewBox={wide ? "0 0 600 180" : "0 0 180 180"}
      preserveAspectRatio="xMidYMid slice"
      style={{ background: pattern.paper }}
    >
      <path
        stroke={pattern.ink}
        strokeWidth={wide ? 3.5 : 5}
        strokeLinecap="round"
        d={wide ? pattern.wide : pattern.small}
      />
    </svg>
  )
}

export function ConciergeArtwork({
  item,
  index,
  slot = "thumb",
  optionPhotoUrl,
}: {
  item: PublicCatalogItem
  index: number
  slot?: "thumb" | "feature" | "detail"
  optionPhotoUrl?: string
}) {
  return optionPhotoUrl ||
    item.photoUrl ||
    (item.illustrationId && item.illustrationId !== "default") ? (
    <StorefrontArtwork
      item={item}
      slot={slot}
      optionPhotoUrl={optionPhotoUrl}
    />
  ) : (
    <Waveform index={index} wide={slot !== "thumb"} />
  )
}
