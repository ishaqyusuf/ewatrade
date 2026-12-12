import { LAGOON, type LagoonPalette } from "./brand-theme"

const { light, dark, fixed } = LAGOON

// Inverse surfaces also supply the PIN gate, splash, and ink on cream actions.
// Photo labels and printed receipts keep the same contrast in either scheme.
function greenTill(p: LagoonPalette) {
  return {
    heroFrom: dark.mist,
    heroTo: dark.sky,
    heroHighlight: dark.line,
    heroForeground: dark.ink,
    heroMuted: dark.muted,
    heroLine: "#ffffff29",
    gold: p.blue,
    goldForeground: p.onBlue,
    ink: p.ink,
    cream: light.paper,
    brandMark: light.paper,
    stageCenter: p.mist,
    stageEdge: p.sky,
    stageInk: p.blue,
    mint: p.wash,
    mintForeground: p.ok,
    amber: p.wash,
    amberForeground: p.partial,
    sky: p.mist,
    skyForeground: p.blue,
    lilac: p.mist,
    lilacForeground: p.blue,
    rose: p.wash,
    roseForeground: p.due,
    cardShadow: fixed.scrim,
    heroWatermark: "#ffffff12",
    heroChip: "#ffffff24",
    heroPressed: "#ffffff52",
    heroUp: dark.ok,
    heroDown: dark.due,
    dotSynced: dark.ok,
    dotOffline: dark.partial,
    dotBusy: dark.blue,
    lilacChip: tintChip(p.blue),
    clear: "transparent",
    queuedHighlight: dark.line,
    queuedFrom: dark.wash,
    queuedTo: dark.paper,
    scrim: fixed.scrim,
    overlayChip: "#070b299e",
    overlayForeground: light.paper,
    switchOff: p.muted,
    switchThumb: p.paper,
    paper: light.paper,
    paperInk: light.ink,
    paperMuted: light.muted,
    paperFaint: light.muted,
    paperLine: light.line,
    paperBand: light.wash,
    paperAccent: light.blue,
    paperOk: light.wash,
    paperOkInk: light.ok,
  } as const
}

export const GREEN_TILL_THEME = {
  light: greenTill(light),
  dark: greenTill(dark),
} as const

export type GreenTillTint = "mint" | "amber" | "sky" | "lilac" | "rose"

/** A tint's foreground at about 14% opacity, for icon chips on tinted cards. */
export function tintChip(foregroundHex: string) {
  return `${foregroundHex}24`
}

export const OWNER_SIGNUP_ART = {
  darkBorder: dark.line,
  glow: { dark: dark.mist, light: dark.mist },
  mark: light.paper,
  darkRoseInk: dark.due,
} as const
