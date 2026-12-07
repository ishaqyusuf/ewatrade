import { ActionButton } from "@/components/mobile/action-button"
import { Icon, type IconKeys } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { cn } from "@/lib/utils"
import type { ReactNode } from "react"
import { View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { FLAT_SECTION_TEXT, useFlatColors } from "./flat-colors"
import { FLAT_GUTTER } from "./flat-row"

/** Grey section label with an optional link on the right (Workshop `.f-sec`). */
export function FlatSection({
  title,
  actionLabel,
  onAction,
  first = false,
}: {
  title: string
  actionLabel?: string
  onAction?: () => void
  /** Straight under the top bar or total: less space above. */
  first?: boolean
}) {
  const colors = useFlatColors()
  return (
    <View
      style={{
        alignItems: "flex-end",
        flexDirection: "row",
        gap: 12,
        justifyContent: "space-between",
        paddingBottom: 6,
        paddingHorizontal: FLAT_GUTTER,
        paddingTop: first ? 10 : 22,
      }}
    >
      <Text
        accessibilityRole="header"
        className={cn(
          "min-w-0 flex-1 text-[14px] font-bold [-rn-line-height:20]",
          FLAT_SECTION_TEXT,
        )}
      >
        {title}
      </Text>
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          className="min-h-8 justify-end"
          haptic
          hitSlop={8}
          noRipple
          onPress={onAction}
        >
          <Text className="text-[14px] font-bold [-rn-line-height:20] text-primary">
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  )
}

/**
 * The one standout on a Shopping screen (Workshop `.f-total`): a grey label,
 * a large amount and a grey line under it, closed by a hairline. No card.
 */
export function FlatTotal({
  label,
  amount,
  sub,
  dot,
  trailing,
  testID,
}: {
  label: string
  amount: string
  sub?: ReactNode
  /** Small status dot before the label (mint = saved, amber = waiting). */
  dot?: "mint" | "amber"
  /** Beside the amount, such as a status tag. */
  trailing?: ReactNode
  testID?: string
}) {
  const colors = useFlatColors()
  return (
    <View
      accessible
      accessibilityLabel={`${label}, ${amount}${typeof sub === "string" ? `, ${sub}` : ""}`}
      style={{
        borderBottomColor: colors.line,
        borderBottomWidth: 1,
        paddingBottom: 16,
        paddingHorizontal: FLAT_GUTTER,
        paddingTop: 6,
      }}
      testID={testID}
    >
      <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
        {dot ? (
          <View
            style={{
              backgroundColor:
                dot === "mint" ? colors.mintForeground : colors.amberForeground,
              borderRadius: 4,
              height: 8,
              width: 8,
            }}
          />
        ) : null}
        <Text
          className={cn(
            "text-[14px] font-bold [-rn-line-height:20]",
            FLAT_SECTION_TEXT,
          )}
        >
          {label}
        </Text>
      </View>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
        <Text
          adjustsFontSizeToFit
          className="min-w-0 flex-shrink text-[36px] font-extrabold tracking-[-1.2px] tabular-nums [-rn-line-height:42] text-foreground"
          numberOfLines={1}
        >
          {amount}
        </Text>
        {trailing}
      </View>
      {typeof sub === "string" ? (
        <Text className="text-[14px] [-rn-line-height:20] text-muted-foreground">
          {sub}
        </Text>
      ) : (
        sub
      )}
    </View>
  )
}

export type FlatTab<K extends string> = {
  key: K
  label: string
  icon?: IconKeys
}

/**
 * Underline tabs (Workshop `.f-tabs`). The underline is always 2.5pt and only
 * changes colour, so Android keeps drawing the picked label.
 */
export function FlatTabs<K extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: FlatTab<K>[]
  value: K
  onChange: (key: K) => void
}) {
  const colors = useFlatColors()
  return (
    <View
      accessibilityRole="tablist"
      style={{
        borderBottomColor: colors.line,
        borderBottomWidth: 1,
        flexDirection: "row",
        paddingHorizontal: 10,
      }}
    >
      {tabs.map((tab) => {
        const selected = tab.key === value
        const tone = selected ? colors.foreground : colors.mutedForeground
        return (
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            className="flex-1"
            haptic="selection"
            key={tab.key}
            noRipple
            onPress={() => onChange(tab.key)}
          >
            <View
              style={{
                alignItems: "center",
                borderBottomColor: selected ? colors.foreground : "transparent",
                borderBottomWidth: 2.5,
                flexDirection: "row",
                gap: 7,
                justifyContent: "center",
                marginBottom: -1,
                minHeight: 46,
              }}
            >
              {tab.icon ? (
                <Icon className="size-[18px]" color={tone} name={tab.icon} />
              ) : null}
              <Text
                className={cn(
                  "text-[15px] font-bold [-rn-line-height:20]",
                  selected ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {tab.label}
              </Text>
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}

/**
 * Docked action bar (Workshop `.foot`): the screen surface with a hairline on
 * top, never a card or a rounded sheet-like bar.
 */
export function FlatActionBar({
  children,
  bottomInset = true,
}: {
  children: ReactNode
  /** Off when the bar rides on the keyboard. */
  bottomInset?: boolean
}) {
  const colors = useFlatColors()
  const insets = useSafeAreaInsets()
  return (
    <View
      style={{
        backgroundColor: colors.surface,
        borderTopColor: colors.line,
        borderTopWidth: 1,
        gap: 8,
        paddingBottom: (bottomInset ? insets.bottom : 0) + 12,
        paddingHorizontal: FLAT_GUTTER,
        paddingTop: 12,
      }}
    >
      {children}
    </View>
  )
}

/** Empty state straight on the surface (Workshop `.f-empty`), no card. */
export function FlatEmpty({
  icon,
  title,
  message,
  actionLabel,
  actionIcon,
  onAction,
  testID,
}: {
  icon: IconKeys
  title: string
  message?: string
  actionLabel?: string
  actionIcon?: IconKeys
  onAction?: () => void
  testID?: string
}) {
  const colors = useFlatColors()
  return (
    <View
      style={{
        alignItems: "center",
        paddingBottom: 24,
        paddingHorizontal: 32,
        paddingTop: 56,
      }}
      testID={testID}
    >
      <Icon
        className="size-[40px]"
        color={colors.mutedForeground}
        name={icon}
        strokeWidth={1.6}
      />
      <Text className="mt-3 text-center text-[20px] font-extrabold [-rn-line-height:26] text-foreground">
        {title}
      </Text>
      {message ? (
        <Text className="mt-1.5 max-w-[280px] text-center text-[16px] [-rn-line-height:22] text-muted-foreground">
          {message}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <View style={{ marginTop: 22, minWidth: 220 }}>
          <ActionButton icon={actionIcon} onPress={onAction} tone="gold">
            {actionLabel}
          </ActionButton>
        </View>
      ) : null}
    </View>
  )
}

export type FlatBannerTone = "warn" | "ok" | "info" | "danger"

/** Banner text per tone (Green Till tint foregrounds, light and dark). */
const BANNER_TEXT: Record<FlatBannerTone, string> = {
  warn: "text-[#8A4B00] dark:text-[#F6C56A]",
  ok: "text-[#135C45] dark:text-[#86D3AE]",
  info: "text-[#1D4F91] dark:text-[#A9C8F7]",
  danger: "text-[#9B1C1C] dark:text-[#F5A3B4]",
}

/** Full-width tinted strip (Workshop `.f-banner`): offline, mismatch, info. */
export function FlatBanner({
  tone,
  icon,
  children,
  action,
}: {
  tone: FlatBannerTone
  icon: IconKeys
  children: ReactNode
  action?: ReactNode
}) {
  const colors = useFlatColors()
  const bg =
    tone === "warn"
      ? colors.amber
      : tone === "ok"
        ? colors.mint
        : tone === "info"
          ? colors.sky
          : colors.rose
  const fg =
    tone === "warn"
      ? colors.amberForeground
      : tone === "ok"
        ? colors.mintForeground
        : tone === "info"
          ? colors.skyForeground
          : colors.roseForeground
  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      style={{
        alignItems: "flex-start",
        backgroundColor: bg,
        flexDirection: "row",
        gap: 10,
        paddingHorizontal: FLAT_GUTTER,
        paddingVertical: 12,
      }}
    >
      <View style={{ marginTop: 1 }}>
        <Icon className="size-[18px]" color={fg} name={icon} />
      </View>
      <View style={{ flex: 1, gap: 6 }}>
        <Text
          className={cn("text-[14px] [-rn-line-height:20]", BANNER_TEXT[tone])}
        >
          {children}
        </Text>
        {action}
      </View>
    </View>
  )
}
