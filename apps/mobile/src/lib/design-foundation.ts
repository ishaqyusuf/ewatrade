import type { IconKeys } from "@/components/ui/icon"
import { LAGOON } from "./brand-theme"

export const LAGOON_FONTS = {
  body: "DMSans480",
  row: "DMSans580",
  action: "DMSans650",
  heading: "DMSans680",
} as const

// Native letterSpacing is in points. Apply the design's em ratio to the
// resolved size, including overrides from the surrounding control.
export function lagoonTextStyle(size = 16, weight: number | string = 400) {
  const numeric = weight === "bold" ? 700 : Number(weight)
  const face = (fontFamily: string, em: number) => ({
    fontFamily,
    letterSpacing: size * em,
  })
  if (size >= 48 && numeric >= 600) return face(LAGOON_FONTS.action, -0.055)
  if (size >= 21 && numeric >= 600) {
    return face(LAGOON_FONTS.heading, size >= 30 ? -0.05 : -0.047)
  }
  if (numeric === 680 || numeric >= 800)
    return face(LAGOON_FONTS.heading, -0.022)
  if (numeric >= 600) return face(LAGOON_FONTS.action, -0.022)
  if (numeric >= 500) return face(LAGOON_FONTS.row, -0.015)
  return face(LAGOON_FONTS.body, -0.012)
}

export const LAGOON_MOTION = {
  enterMs: 210,
  returnMs: 160,
  enterOffset: 8,
  loadingPulseMs: 1200,
} as const

// Stable identity colors, independent of business status and theme.
export const MOBILE_ACCOUNT_AVATAR_TOKENS = {
  foreground: "#FFFFFF",
  backgrounds: [
    "#166451",
    "#1D4ED8",
    "#6D28D9",
    "#9D174D",
    "#9A3412",
    "#0E7490",
    "#4338CA",
  ],
} as const

export const MOBILE_OPERATIONAL_BOTTOM_TAB_TOKENS = {
  activeForeground: LAGOON.dark.blue,
  centerAccent: LAGOON.dark.blue,
  centerForeground: LAGOON.dark.onBlue,
  centerSurface: LAGOON.dark.paper,
  darkBorder: LAGOON.dark.line,
  inactiveForeground: LAGOON.dark.muted,
  shadow: LAGOON.light.ink,
  surface: LAGOON.dark.paper,
} as const

export const MOBILE_DESIGN_FOUNDATION = {
  colorRoles: {
    accent:
      "Small emphasis surfaces, filter affordances, and selected soft states.",
    background: "App canvas for light and dark mode.",
    card: "Primary operational cards, lists, and sheet surfaces.",
    destructive: "Dangerous actions and destructive confirmation states.",
    foreground: "Primary readable text and high-emphasis icons.",
    muted: "Secondary surfaces and disabled or supporting metadata.",
    primary: "Primary ẸwáTrade action and brand emphasis.",
    success: "Online, synced, complete, and positive operational states.",
    warn: "Money, warning, pending, and attention states.",
  },
  components: {
    actionButton:
      "Primary full-width CTA using the shared haptic Button primitive with auth-style sizing, icons, and loading state.",
    emptyState: "Calm empty or first-use state with optional icon and action.",
    floatingSheet:
      "GND-style detached bottom sheet with keyboard-aware scroll content.",
    formField:
      "Auth-style label, helper, error, icon, and input wrapper for short operational forms.",
    otpInput: "Segmented verification entry for email code flows.",
    pressable: "Haptic press/ripple primitive for all app actions.",
    quantityStepper:
      "Plus/minus/numeric quantity entry with keyboard-safe input.",
    statusBadge:
      "Compact semantic status chip for stock, sync, payment, and links.",
    statusBanner:
      "Full-width operational notice for offline, failed, pending, or success states.",
    timelineRow:
      "Compact progress/event row for sync, order, delivery, and follow-up states.",
  },
  iconDefaults: {
    emptyState: "Info" satisfies IconKeys,
    error: "TriangleAlert" satisfies IconKeys,
    pending: "Clock" satisfies IconKeys,
    success: "CheckCircle2" satisfies IconKeys,
    warning: "TriangleAlert" satisfies IconKeys,
  },
  layout: {
    compactCardRadiusClass: "rounded-[14px]",
    floatingControlRadiusClass: "rounded-full",
    formGapClass: "gap-4",
    iconButtonSizeClass: "h-[48px] w-[48px]",
    minimumTapTargetClass: "min-h-[48px]",
    screenGapClass: "gap-5",
  },
} as const

export type MobileDesignStatusTone =
  | "default"
  | "destructive"
  | "muted"
  | "primary"
  | "success"
  | "warning"
