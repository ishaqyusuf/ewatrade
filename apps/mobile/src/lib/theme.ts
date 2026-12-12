import { DarkTheme, DefaultTheme, type Theme } from "@react-navigation/native"
import { LAGOON_FONTS } from "./design-foundation"
import { THEME } from "./theme-palette"

export { THEME } from "./theme-palette"

const fonts: Theme["fonts"] = {
  regular: { fontFamily: LAGOON_FONTS.body, fontWeight: "normal" },
  medium: { fontFamily: LAGOON_FONTS.row, fontWeight: "normal" },
  bold: { fontFamily: LAGOON_FONTS.action, fontWeight: "normal" },
  heavy: { fontFamily: LAGOON_FONTS.heading, fontWeight: "normal" },
}

export const NAV_THEME: Record<"light" | "dark", Theme> = {
  light: {
    ...DefaultTheme,
    fonts,
    colors: {
      background: THEME.light.background,
      border: THEME.light.border,
      card: THEME.light.card,
      notification: THEME.light.destructive,
      primary: THEME.light.primary,
      text: THEME.light.foreground,
    },
  },
  dark: {
    ...DarkTheme,
    fonts,
    colors: {
      background: THEME.dark.background,
      border: THEME.dark.border,
      card: THEME.dark.card,
      notification: THEME.dark.destructive,
      primary: THEME.dark.primary,
      text: THEME.dark.foreground,
    },
  },
}
