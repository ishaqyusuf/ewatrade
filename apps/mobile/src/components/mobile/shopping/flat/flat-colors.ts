import { useColorScheme, useColors } from "@/hooks/use-color"
import { GREEN_TILL_THEME } from "@/lib/green-till-theme"

export const FLAT_SECTION_TEXT = "text-muted-foreground"

export type FlatColors = ReturnType<typeof useFlatColors>

export function useFlatColors() {
  const { colorScheme } = useColorScheme()
  const scheme = colorScheme === "dark" ? "dark" : "light"
  const colors = useColors()
  const palette = GREEN_TILL_THEME[scheme]
  return {
    ...colors,
    surface: colors.background,
    line: colors.border,
    section: colors.mutedForeground,
    highlight: colors.accent,
    goldIcon: colors.primary,
    gold: palette.gold,
    goldForeground: palette.goldForeground,
    mint: palette.mint,
    mintForeground: palette.mintForeground,
    amber: palette.amber,
    amberForeground: palette.amberForeground,
    sky: palette.sky,
    skyForeground: palette.skyForeground,
    rose: palette.rose,
    roseForeground: palette.roseForeground,
    scheme,
  }
}
