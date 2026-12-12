// Lagoon 01. Keep the native palette independent of the handoff files at runtime.
export const LAGOON = {
  light: {
    paper: "#ffffff",
    ink: "#151733",
    muted: "#646579",
    line: "#e8e8ee",
    blue: "#344ae2",
    onBlue: "#ffffff",
    ok: "#087859",
    partial: "#a25706",
    due: "#ba3b2e",
    wash: "#f2f3f8",
    mist: "#edf0ff",
    sky: "#cbd7ff",
  },
  dark: {
    paper: "#101221",
    ink: "#f7f7ff",
    muted: "#b5b7ce",
    line: "#282b42",
    blue: "#a4b3ff",
    onBlue: "#14183a",
    ok: "#63dfb8",
    partial: "#ffc078",
    due: "#ff948a",
    wash: "#1f2238",
    mist: "#222946",
    sky: "#101732",
  },
  fixed: { scrim: "#070B295E", attention: "#FF582E" },
} as const

export type LagoonPalette = typeof LAGOON.light | typeof LAGOON.dark

function brand(p: LagoonPalette) {
  return {
    background: p.paper,
    foreground: p.ink,
    card: p.paper,
    cardForeground: p.ink,
    popover: p.paper,
    popoverForeground: p.ink,
    primary: p.blue,
    primaryForeground: p.onBlue,
    secondary: p.mist,
    secondaryForeground: p.ink,
    muted: p.wash,
    mutedForeground: p.muted,
    accent: p.mist,
    accentForeground: p.blue,
    border: p.line,
    input: p.wash,
    ring: p.blue,
    chart1: p.blue,
  } as const
}

export const BRAND_THEME = {
  light: brand(LAGOON.light),
  dark: brand(LAGOON.dark),
} as const
