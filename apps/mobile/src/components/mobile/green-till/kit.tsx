// Green Till shared building blocks (DESIGN-SYSTEM.md component map).
import { Icon, type IconKeys } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Switch } from "@/components/ui/switch"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColorScheme, useColors } from "@/hooks/use-color"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { GREEN_TILL_THEME, type GreenTillTint } from "@/lib/green-till-theme"
import { cn } from "@/lib/utils"
import { Children, Fragment, type ReactNode } from "react"
import { ScrollView, useWindowDimensions } from "react-native"

function useTint(tint: GreenTillTint | "muted" | "gold") {
  const { colorScheme } = useColorScheme()
  const palette = GREEN_TILL_THEME[colorScheme]
  const colors = useColors()
  // "muted": a neutral grey avatar for rows that aren't set up yet.
  if (tint === "muted") return { bg: colors.muted, fg: colors.mutedForeground }
  return { bg: palette[tint], fg: palette[`${tint}Foreground`] }
}

/* ---------- SectionHeader ---------- */

export function SectionHeader({
  actionLabel,
  onAction,
  title,
  trailing,
}: {
  actionLabel?: string
  onAction?: () => void
  title: string
  trailing?: ReactNode
}) {
  return (
    <View className="mb-2 mt-6 flex-row items-center justify-between gap-3">
      <Text
        accessibilityRole="header"
        className="min-w-0 flex-1 text-[21px] font-bold tracking-tight [-rn-line-height:26] text-foreground"
      >
        {title}
      </Text>
      {trailing}
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          className="min-h-12 justify-center"
          haptic
          hitSlop={8}
          onPress={onAction}
        >
          <Text className="text-sm font-bold [-rn-line-height:18] text-primary">
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  )
}

/* ---------- QuickActionRow ---------- */

export type QuickActionItem = {
  disabled?: boolean
  gold?: boolean
  icon: IconKeys
  label: string
  onPress: () => void
  testID?: string
}

export function QuickActionRow({
  actions,
  columns,
}: {
  actions: QuickActionItem[]
  /** Keep a short last row aligned to a grid of this many columns. */
  columns?: number
}) {
  const largeText = useLargeTextLayout()
  return (
    <View
      className={cn(
        "mb-1 mt-[18px]",
        largeText ? "flex-row flex-wrap gap-y-3" : "flex-row gap-1.5",
      )}
    >
      {actions.map((action) => (
        <Pressable
          key={action.label}
          accessibilityLabel={action.label}
          accessibilityRole="button"
          accessibilityState={{ disabled: action.disabled }}
          className={cn(
            "min-h-[52px] items-center justify-center gap-2 py-2",
            largeText ? "w-1/2" : "flex-1",
            action.disabled && "opacity-[0.36]",
          )}
          disabled={action.disabled}
          haptic
          onPress={action.onPress}
          testID={action.testID}
          transition
        >
          <Icon className="size-6 text-primary" name={action.icon} />
          <Text
            className={cn(
              "text-center text-sm font-semibold leading-5",
              action.gold ? "text-primary" : "text-foreground",
            )}
          >
            {action.label}
          </Text>
        </Pressable>
      ))}
      {columns && !largeText
        ? Array.from(
            { length: Math.max(0, columns - actions.length) },
            (_, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed spacers
              <View className="flex-1" key={`spacer-${index}`} />
            ),
          )
        : null}
    </View>
  )
}

/* ---------- AttentionRail ---------- */

export type AttentionItem = {
  icon: IconKeys
  key: string
  onPress?: () => void
  sub: string
  tint: GreenTillTint
  title: string
}

/** Horizontal actions for what needs attention. Renders nothing when empty. */
export function AttentionRail({ items }: { items: AttentionItem[] }) {
  if (!items.length) return null
  return (
    <ScrollView
      contentContainerStyle={{
        gap: 10,
        paddingBottom: 6,
        paddingHorizontal: 18,
      }}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -18 }}
    >
      {items.map((item) => (
        <AttentionCard item={item} key={item.key} />
      ))}
    </ScrollView>
  )
}

function AttentionCard({ item }: { item: AttentionItem }) {
  const tint = useTint(item.tint)
  return (
    <Pressable
      accessibilityLabel={`${item.title}. ${item.sub}`}
      accessibilityRole={item.onPress ? "button" : undefined}
      className="min-w-[152px] max-w-[232px] py-3 active:opacity-[0.66]"
      disabled={!item.onPress}
      haptic
      onPress={item.onPress}
      transition={Boolean(item.onPress)}
    >
      <View className="flex-row items-start gap-2">
        <Icon className="size-6" color={tint.fg} name={item.icon} />
        <View className="min-w-0 flex-1">
          <Text className="text-base font-semibold leading-[22px]">
            {item.title}
          </Text>
          <Text className="text-sm leading-5 text-muted-foreground">
            {item.sub}
          </Text>
        </View>
      </View>
    </Pressable>
  )
}

/* ---------- ListCard + RecordRow ---------- */

export function ListCard({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children).filter(Boolean)
  return (
    <View>
      {rows.map((row, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows keep their order
        <Fragment key={index}>
          {index > 0 ? <View className="h-px bg-border" /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  )
}

/**
 * Inset hairline for a pressable row that bleeds to its card edges: the row
 * owns the padding (so its ripple reaches both edges) and the line keeps the
 * card's 14pt inset.
 */
export function RowDivider({
  position = "bottom",
}: { position?: "top" | "bottom" }) {
  return (
    <View
      pointerEvents="none"
      className={cn(
        "absolute left-3.5 right-3.5 h-px bg-border",
        position === "top" ? "top-0" : "bottom-0",
      )}
    />
  )
}

export function RecordRow({
  accessibilityLabel,
  amount,
  avatar,
  danger = false,
  meta,
  onPress,
  status,
  testID,
  title,
  stackDetails = false,
}: {
  accessibilityLabel?: string
  amount?: string
  avatar: {
    icon?: IconKeys
    initials?: string
    tint: GreenTillTint | "muted" | "gold"
  }
  /** Destructive action, such as "Turn off app lock": the title turns red. */
  danger?: boolean
  /** One line, or several stacked lines (contact, then activity). */
  meta?: string | string[]
  onPress?: () => void
  status?: ReactNode
  testID?: string
  title: string
  /** Opt in to a vertical record layout at large accessibility text sizes. */
  stackDetails?: boolean
}) {
  const tint = useTint(avatar.tint)
  const largeText = useLargeTextLayout()
  const { width, fontScale } = useWindowDimensions()
  const stacked =
    (largeText && stackDetails) ||
    fontScale >= 1.5 ||
    (width < 360 && Boolean(amount || status))
  const lines = largeText || stacked ? undefined : 1
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={onPress ? "button" : undefined}
      className={cn(
        "min-h-[68px] gap-3 py-3",
        onPress && "active:opacity-[0.66]",
        stacked ? "items-start" : "flex-row items-center",
      )}
      disabled={!onPress}
      haptic
      onPress={onPress}
      testID={testID}
    >
      <View
        style={{
          alignItems: "center",
          backgroundColor: tint.bg,
          borderRadius: 999,
          height: 43,
          justifyContent: "center",
          width: 43,
        }}
      >
        {avatar.icon ? (
          <Icon className="size-[18px]" color={tint.fg} name={avatar.icon} />
        ) : (
          <Text
            maxFontSizeMultiplier={1.3}
            style={{ color: tint.fg, fontSize: 15, fontWeight: "600" }}
          >
            {avatar.initials}
          </Text>
        )}
      </View>
      <View className={stacked ? "w-full" : "min-w-0 flex-1"}>
        <Text
          className={cn(
            "text-base font-semibold [-rn-line-height:22]",
            danger ? "text-destructive" : "text-foreground",
          )}
          numberOfLines={lines}
        >
          {title}
        </Text>
        {(Array.isArray(meta) ? meta : meta ? [meta] : []).map((line) => (
          <Text
            key={line}
            className="text-sm [-rn-line-height:20] text-muted-foreground"
            numberOfLines={lines}
          >
            {line}
          </Text>
        ))}
      </View>
      {amount || status ? (
        <View
          className={stacked ? "w-full items-start" : "max-w-[55%] items-end"}
        >
          {amount ? (
            <Text className="text-base font-bold tabular-nums text-foreground">
              {amount}
            </Text>
          ) : null}
          {status}
        </View>
      ) : null}
    </Pressable>
  )
}

/* ---------- StatusPill ---------- */

export type StatusPillTone = "danger" | "info" | "muted" | "ok" | "warn"

const PILL_TINT: Record<Exclude<StatusPillTone, "muted">, GreenTillTint> = {
  danger: "rose",
  info: "sky",
  ok: "mint",
  warn: "amber",
}

export function StatusPill({
  icon,
  label,
  tone,
}: {
  icon?: IconKeys
  label: string
  tone: StatusPillTone
}) {
  const { colorScheme } = useColorScheme()
  const colors = useColors()
  const palette = GREEN_TILL_THEME[colorScheme]
  const tint = tone === "muted" ? null : PILL_TINT[tone]
  const fg = tint ? palette[`${tint}Foreground`] : colors.mutedForeground
  return (
    <View className="flex-row items-center gap-1">
      {icon ? <Icon className="size-[17px]" color={fg} name={icon} /> : null}
      <Text
        style={{
          color: fg,
          flexShrink: 1,
          fontSize: 14,
          lineHeight: 20,
          fontWeight: "500",
        }}
      >
        {label}
      </Text>
    </View>
  )
}

/* ---------- SetupSteps ---------- */

export type SetupStep = {
  key: string
  onPress?: () => void
  /** Optional icon instead of the step number (e.g. an optional task). */
  icon?: IconKeys
  state: "done" | "locked" | "now" | "todo"
  sub: string
  title: string
}

export function SetupSteps({ steps }: { steps: SetupStep[] }) {
  return (
    <View className="mt-4">
      {steps.map((step, index) => (
        <Fragment key={step.key}>
          {index > 0 ? <View className="h-px bg-border" /> : null}
          <Pressable
            accessibilityRole={step.onPress ? "button" : undefined}
            accessibilityState={{ disabled: step.state === "locked" }}
            className={cn(
              "min-h-[58px] flex-row items-center gap-3 py-3.5",
              step.state === "locked" && "opacity-60",
            )}
            disabled={!step.onPress}
            haptic
            onPress={step.onPress}
          >
            <View
              className={cn(
                "size-[30px] items-center justify-center rounded-full border-[1.5px]",
                step.state === "now" && "border-primary bg-primary",
                step.state === "done" && "border-transparent bg-tint-mint",
                (step.state === "locked" || step.state === "todo") &&
                  "border-border",
              )}
            >
              {step.state === "done" ? (
                <Icon
                  className="size-[15px] text-tint-mint-foreground"
                  name="Check"
                />
              ) : step.state === "locked" ? (
                <Icon
                  className="size-[14px] text-muted-foreground"
                  name="Lock"
                />
              ) : step.icon ? (
                <Icon
                  className="size-[15px] text-muted-foreground"
                  name={step.icon}
                />
              ) : (
                <Text
                  className={cn(
                    "text-sm font-semibold",
                    step.state === "now"
                      ? "text-primary-foreground"
                      : "text-muted-foreground",
                  )}
                >
                  {index + 1}
                </Text>
              )}
            </View>
            <View className="min-w-0 flex-1">
              <Text
                className={cn(
                  "text-sm font-bold [-rn-line-height:22]",
                  step.state === "done"
                    ? "text-muted-foreground line-through"
                    : "text-foreground",
                )}
              >
                {step.title}
              </Text>
              <Text className="text-sm [-rn-line-height:22] text-muted-foreground">
                {step.sub}
              </Text>
            </View>
            {step.onPress ? (
              <Icon
                className="size-[18px] text-muted-foreground"
                name="ChevronRight"
              />
            ) : null}
          </Pressable>
        </Fragment>
      ))}
    </View>
  )
}

/* ---------- GhostPreview ---------- */

/** A dashed preview of a surface that fills in later (empty states). */
export function GhostPreview({
  bars = [30, 45, 25, 60, 50, 70, 40],
  icon = "Sparkles",
  message,
  variant = "chart",
}: {
  bars?: number[]
  icon?: IconKeys
  message: string
  variant?: "chart" | "rows"
}) {
  const colors = useColors()
  return (
    <View
      accessible
      accessibilityLabel={message}
      className="mt-4 border-t border-border py-4"
    >
      <View className="flex-row items-center gap-1.5">
        <Icon className="size-[14px] text-muted-foreground" name={icon} />
        <Text className="flex-1 text-sm text-muted-foreground">{message}</Text>
      </View>
      {variant === "rows" ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="mt-2.5 gap-3"
        >
          {["one", "two", "three"].map((key) => (
            <View
              key={key}
              className="flex-row items-center gap-3 border-b border-dashed border-border py-3"
            >
              <View className="size-[42px] rounded-[14px] bg-border" />
              <View className="flex-1 gap-2">
                <View className="h-2.5 w-3/4 rounded bg-border" />
                <View className="h-2 w-1/2 rounded bg-border" />
              </View>
              <View className="h-2.5 w-12 rounded bg-border" />
            </View>
          ))}
        </View>
      ) : (
        <View className="mt-2.5 h-[46px] flex-row items-end gap-1.5">
          {bars.map((height, index) => (
            <View
              // biome-ignore lint/suspicious/noArrayIndexKey: decorative bars
              key={index}
              style={{
                backgroundColor: colors.border,
                borderRadius: 4,
                flex: 1,
                height: `${height}%`,
                opacity: 0.7,
              }}
            />
          ))}
        </View>
      )}
    </View>
  )
}

/* ---------- NudgeCard ---------- */

export function NudgeCard({
  actionLabel,
  icon,
  onAction,
  sub,
  testID,
  tint,
  title,
}: {
  actionLabel?: string
  icon: IconKeys
  onAction?: () => void
  sub: string
  testID?: string
  tint: GreenTillTint
  title: string
}) {
  const colors = useTint(tint)
  return (
    <View
      className="mt-4 min-h-[68px] flex-row items-center gap-3 border-y border-border py-3"
      testID={testID}
    >
      <View
        style={{
          alignItems: "center",
          backgroundColor: colors.bg,
          borderRadius: 12,
          height: 40,
          justifyContent: "center",
          width: 40,
        }}
      >
        <Icon className="size-[20px]" color={colors.fg} name={icon} />
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-base font-semibold [-rn-line-height:22] text-foreground">
          {title}
        </Text>
        <Text className="text-sm [-rn-line-height:22] text-muted-foreground">
          {sub}
        </Text>
      </View>
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          className="min-h-12 justify-center pl-1"
          haptic
          hitSlop={6}
          onPress={onAction}
        >
          <Text className="text-sm font-semibold text-primary">
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  )
}

/* ---------- ToggleRow ---------- */

export function ToggleRow({
  disabled,
  icon,
  onValueChange,
  sub,
  title,
  value,
}: {
  disabled?: boolean
  /** Optional tinted icon tile, as in the Settings Answer Card rows. */
  icon?: { name: IconKeys; tint: GreenTillTint }
  onValueChange: (value: boolean) => void
  sub?: string
  title: string
  value: boolean
}) {
  return (
    <View className="min-h-[52px] flex-row items-center gap-3 py-3">
      {icon ? <ToggleRowIcon icon={icon} /> : null}
      <View className="min-w-0 flex-1">
        <Text className="text-base font-semibold [-rn-line-height:22] text-foreground">
          {title}
        </Text>
        {sub ? (
          <Text className="text-sm [-rn-line-height:22] text-muted-foreground">
            {sub}
          </Text>
        ) : null}
      </View>
      <Switch
        accessibilityLabel={title}
        checked={value}
        disabled={disabled}
        onCheckedChange={onValueChange}
      />
    </View>
  )
}

function ToggleRowIcon({
  icon,
}: {
  icon: { name: IconKeys; tint: GreenTillTint }
}) {
  const tint = useTint(icon.tint)
  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: tint.bg,
        borderRadius: 10,
        height: 34,
        justifyContent: "center",
        width: 34,
      }}
    >
      <Icon className="size-[17px]" color={tint.fg} name={icon.name} />
    </View>
  )
}
