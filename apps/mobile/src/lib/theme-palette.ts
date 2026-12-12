import { BRAND_THEME, LAGOON, type LagoonPalette } from "./brand-theme"
import { GREEN_TILL_THEME } from "./green-till-theme"

function statusColors(p: LagoonPalette) {
  return {
    success: p.ok,
    successForeground: p.paper,
    warn: p.partial,
    warnForeground: p.paper,
    destructive: p.due,
    destructiveForeground: p.paper,
    overlay: LAGOON.fixed.scrim,
    skeleton: p.wash,
    radius: "18px",
    chart2: p.ok,
    chart3: p.partial,
    chart4: p.ink,
    chart5: p.due,
  }
}

export const THEME = {
  light: {
    ...BRAND_THEME.light,
    ...statusColors(LAGOON.light),
    skeletonHighlight: "rgba(255, 255, 255, 0.75)",
  },
  dark: {
    ...BRAND_THEME.dark,
    ...statusColors(LAGOON.dark),
    skeletonHighlight: "rgba(255, 255, 255, 0.08)",
  },
}

type ColorScheme = "dark" | "light"

/** Every color CSS variable the app's className tokens read, for one scheme. */
export function themeColorVars(colorScheme: ColorScheme) {
  const colors = THEME[colorScheme]
  const greenTill = GREEN_TILL_THEME[colorScheme]

  return {
    "--accent": colors.accent,
    "--accent-foreground": colors.accentForeground,
    "--background": colors.background,
    "--border": colors.border,
    "--card": colors.card,
    "--card-foreground": colors.cardForeground,
    "--chart-1": colors.chart1,
    "--chart-2": colors.chart2,
    "--chart-3": colors.chart3,
    "--chart-4": colors.chart4,
    "--chart-5": colors.chart5,
    "--destructive": colors.destructive,
    "--destructive-foreground": colors.destructiveForeground,
    "--foreground": colors.foreground,
    "--input": colors.input,
    "--muted": colors.muted,
    "--muted-foreground": colors.mutedForeground,
    "--overlay": colors.overlay,
    "--popover": colors.popover,
    "--popover-foreground": colors.popoverForeground,
    "--primary": colors.primary,
    "--primary-foreground": colors.primaryForeground,
    "--radius": colors.radius,
    "--ring": colors.ring,
    "--secondary": colors.secondary,
    "--secondary-foreground": colors.secondaryForeground,
    "--success": colors.success,
    "--success-foreground": colors.successForeground,
    "--warn": colors.warn,
    "--warn-foreground": colors.warnForeground,
    "--gold": greenTill.gold,
    "--gold-foreground": greenTill.goldForeground,
    "--ink": greenTill.ink,
    "--cream": greenTill.cream,
    "--tint-mint": greenTill.mint,
    "--tint-mint-foreground": greenTill.mintForeground,
    "--tint-amber": greenTill.amber,
    "--tint-amber-foreground": greenTill.amberForeground,
    "--tint-sky": greenTill.sky,
    "--tint-sky-foreground": greenTill.skyForeground,
    "--tint-lilac": greenTill.lilac,
    "--tint-lilac-foreground": greenTill.lilacForeground,
    "--tint-rose": greenTill.rose,
    "--tint-rose-foreground": greenTill.roseForeground,
  } satisfies Record<`--${string}`, string>
}
