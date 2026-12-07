import { useColorScheme, useColors } from "@/hooks/use-color"
import { GREEN_TILL_THEME } from "@/lib/green-till-theme"

/**
 * Flat Shopping tokens (Workshop shopper-app 01 Plain rows): one surface per
 * screen, hairline dividers, a grey section label and a soft highlight for a
 * just-added line. Everything else comes from the app theme.
 */
const FLAT = {
  light: {
    surface: "#FFFFFF",
    line: "#E6EAF1",
    section: "#5E687C",
    highlight: "#FFF6E2",
    goldIcon: "#B97300",
  },
  dark: {
    surface: "#0C1017",
    line: "#232B38",
    section: "#9AA6B8",
    highlight: "#2A2412",
    goldIcon: "#F5B12E",
  },
} as const

/** Grey section label colour as a className (Text colour without `style`). */
export const FLAT_SECTION_TEXT = "text-[#5E687C] dark:text-[#9AA6B8]"

export type FlatColors = ReturnType<typeof useFlatColors>

export function useFlatColors() {
  const { colorScheme } = useColorScheme()
  const scheme = colorScheme === "dark" ? "dark" : "light"
  const colors = useColors()
  const palette = GREEN_TILL_THEME[scheme]
  return {
    ...colors,
    ...FLAT[scheme],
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
