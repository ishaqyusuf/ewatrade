import type { CSSProperties } from "react"
import type { StorefrontComposition } from "../../../storefront-contracts/src/manifest"

export function editorialTheme(
  composition: StorefrontComposition,
): CSSProperties & Record<string, string> {
  return {
    ...(composition.theme.accent !== "#171717"
      ? { "--tf-ink": composition.theme.accent }
      : {}),
    ...(composition.theme.background !== "#ffffff"
      ? { "--tf-paper": composition.theme.background }
      : {}),
    ...(composition.theme.font === "serif"
      ? { "--tf-body-font": "Georgia, serif" }
      : {}),
    "--tf-radius":
      composition.theme.radius === "rounded"
        ? "12px"
        : composition.theme.radius === "none"
          ? "0px"
          : "4px",
  }
}

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
]
const hex = (color: Rgb) =>
  `#${color.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`
const luminance = (color: Rgb) => {
  const [r, g, b] = color.map((value) => {
    const s = value / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** WCAG contrast ratio between two #rrggbb colours. */
export function contrastRatio(a: string, b: string) {
  const [light, dark] = [luminance(rgb(a)), luminance(rgb(b))].sort(
    (x, y) => y - x,
  ) as [number, number]
  return (light + 0.05) / (dark + 0.05)
}
const mix = (from: string, to: string, amount: number) => {
  const [a, b] = [rgb(from), rgb(to)]
  return hex(
    a.map((value, index) => value + ((b[index] ?? 0) - value) * amount) as Rgb,
  )
}
/** Moves `color` toward `target` in 5% steps until `ok` holds (target always does). */
const nudge = (
  color: string,
  target: string,
  ok: (value: string) => boolean,
) => {
  for (let step = 0; step <= 20; step++) {
    const value = mix(color, target, step / 20)
    if (ok(value)) return value
  }
  return target
}

/** The darkest secondary text canvas templates print on the page background. */
const CANVAS_MUTED_TEXT = "#737373"

/**
 * Canvas templates print dark text, so a merchant background is lightened
 * (keeping its hue) until secondary text stays readable, and the accent used
 * as text is darkened until it reads against that background (WCAG AA 4.5:1).
 */
export function readableCanvasColors(theme: {
  accent: string
  background: string
}) {
  const background = nudge(
    theme.background,
    "#ffffff",
    (value) => contrastRatio(CANVAS_MUTED_TEXT, value) >= 4.5,
  )
  const accentText = nudge(
    theme.accent,
    "#171717",
    (value) => contrastRatio(value, background) >= 4.5,
  )
  return { background, accentText }
}

/**
 * Text and icon colour printed on a solid accent fill (buttons, the active
 * category chip): white or near-black, whichever contrasts more with the accent.
 */
export function onAccentColor(accent: string) {
  return contrastRatio("#ffffff", accent) >= contrastRatio("#171717", accent)
    ? "#ffffff"
    : "#171717"
}
