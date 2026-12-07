import { Icon, type IconKeys } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import {
  Children,
  type ReactElement,
  type ReactNode,
  cloneElement,
  isValidElement,
} from "react"
import { View } from "react-native"
import { type FlatColors, useFlatColors } from "./flat-colors"

/** Side padding of every flat row and section (Workshop 18pt). */
export const FLAT_GUTTER = 18
/** Gap between a row's lead and its text. */
const LEAD_GAP = 12

/**
 * Hairline across the screen. `inset` starts it at the text (rows with a lead
 * pass the lead's width); `absolute` pins it to the top of its parent.
 */
export function FlatDivider({
  inset = 0,
  position,
}: {
  inset?: number
  position?: "top" | "bottom"
}) {
  const { line } = useFlatColors()
  return (
    <View
      pointerEvents="none"
      style={
        position
          ? {
              backgroundColor: line,
              height: 1,
              left: inset,
              position: "absolute",
              right: 0,
              [position]: 0,
            }
          : { backgroundColor: line, height: 1, marginLeft: inset }
      }
    />
  )
}

export type FlatLeadTone = "default" | "gold" | "mint" | "muted" | "rose"

function leadColor(colors: FlatColors, tone: FlatLeadTone) {
  if (tone === "gold") return colors.goldIcon
  if (tone === "mint") return colors.mintForeground
  if (tone === "muted") return colors.mutedForeground
  if (tone === "rose") return colors.destructive
  return colors.foreground
}

/** 40pt plain icon at the start of a row (no circle fill). */
export function FlatLead({
  icon,
  tone = "default",
}: {
  icon: IconKeys
  tone?: FlatLeadTone
}) {
  const colors = useFlatColors()
  return (
    <View
      style={{
        alignItems: "center",
        height: 40,
        justifyContent: "center",
        width: 40,
      }}
    >
      <Icon
        className="size-[22px]"
        color={leadColor(colors, tone)}
        name={icon}
      />
    </View>
  )
}

export type FlatRowProps = {
  title: ReactNode
  /** One grey line under the title, or any node (tags, warnings). */
  sub?: ReactNode
  /** A `FlatLead`, a photo thumb or an avatar. */
  lead?: ReactNode
  /** Width of the lead, so the divider starts at the text. Default 40. */
  leadWidth?: number
  /** Right side: an amount, a tag, a switch or a stepper. */
  end?: ReactNode
  onPress?: () => void
  /** A chevron on pressable rows that open another screen. */
  chevron?: boolean
  /** Draw the inset hairline above this row. `FlatRows` sets it. */
  divider?: boolean
  /** The just-added highlight. */
  highlighted?: boolean
  danger?: boolean
  disabled?: boolean
  accessibilityLabel?: string
  accessibilityHint?: string
  testID?: string
  /** Top-align the lead and end (rows with steppers or several lines). */
  alignTop?: boolean
  minHeight?: number
  /** Side padding; 0 for rows inside a sheet that has its own padding. */
  gutter?: number
}

/**
 * Full-width flat row (Workshop `.f-row`): lead, title over a grey sub line,
 * an end slot and an optional chevron. Padding lives inside the row so the
 * pressed overlay and Android ripple reach both screen edges.
 */
export function FlatRow({
  title,
  sub,
  lead,
  leadWidth = 40,
  end,
  onPress,
  chevron = Boolean(onPress),
  divider = false,
  highlighted = false,
  danger = false,
  disabled = false,
  accessibilityLabel,
  accessibilityHint,
  testID,
  alignTop = false,
  minHeight = 60,
  gutter = FLAT_GUTTER,
}: FlatRowProps) {
  const colors = useFlatColors()
  const largeText = useLargeTextLayout()
  const lines = largeText ? undefined : 1
  const content = (pressed: boolean) => (
    <View
      style={{
        alignItems: alignTop ? "flex-start" : "center",
        backgroundColor: pressed
          ? colors.muted
          : highlighted
            ? colors.highlight
            : "transparent",
        flexDirection: "row",
        gap: LEAD_GAP,
        minHeight,
        paddingHorizontal: gutter,
        paddingVertical: 10,
      }}
    >
      {divider ? (
        <FlatDivider
          inset={gutter + (lead ? leadWidth + LEAD_GAP : 0)}
          position="top"
        />
      ) : null}
      {lead}
      <View style={{ flex: 1, minWidth: 0 }}>
        {typeof title === "string" ? (
          <Text
            className={
              danger
                ? "text-[16px] font-bold [-rn-line-height:22] text-destructive"
                : "text-[16px] font-bold [-rn-line-height:22] text-foreground"
            }
            numberOfLines={lines}
          >
            {title}
          </Text>
        ) : (
          title
        )}
        {typeof sub === "string" ? (
          <Text
            className="text-[14px] [-rn-line-height:20] text-muted-foreground"
            numberOfLines={lines}
          >
            {sub}
          </Text>
        ) : (
          sub
        )}
      </View>
      {end}
      {chevron && onPress ? (
        <Icon
          className="size-[18px]"
          color={colors.mutedForeground}
          name="ChevronRight"
        />
      ) : null}
    </View>
  )
  if (!onPress) {
    return (
      <View accessibilityLabel={accessibilityLabel} testID={testID}>
        {content(false)}
      </View>
    )
  }
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      className="w-full"
      disabled={disabled}
      haptic
      onPress={onPress}
      rippleColor="foreground"
      rippleOpacity={0.06}
      testID={testID}
    >
      {({ pressed }) => content(pressed && !disabled)}
    </Pressable>
  )
}

/**
 * A run of flat rows: draws the inset hairline between them. Rows that set
 * `divider` themselves keep their choice.
 */
export function FlatRows({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children).filter(isValidElement)
  return (
    <View>
      {rows.map((row, index) =>
        cloneElement(row as ReactElement<{ divider?: boolean }>, {
          divider: (row.props as { divider?: boolean }).divider ?? index > 0,
        }),
      )}
    </View>
  )
}

/** Amount over an optional tag, right-aligned at the end of a row. */
export function FlatRowEnd({
  amount,
  children,
}: {
  amount?: string
  children?: ReactNode
}) {
  return (
    <View style={{ alignItems: "flex-end", gap: 4 }}>
      {amount ? (
        <Text className="text-[16px] font-bold tabular-nums [-rn-line-height:22] text-foreground">
          {amount}
        </Text>
      ) : null}
      {children}
    </View>
  )
}

/** 40pt round avatar for a person row: initials, or a muted icon. */
export function FlatAvatar({
  initials,
  icon = "User",
}: {
  initials?: string
  icon?: IconKeys
}) {
  const colors = useFlatColors()
  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: colors.muted,
        borderRadius: 20,
        height: 40,
        justifyContent: "center",
        width: 40,
      }}
    >
      {initials ? (
        <Text className="text-[14px] font-extrabold [-rn-line-height:18] text-foreground">
          {initials}
        </Text>
      ) : (
        <Icon
          className="size-[20px]"
          color={colors.mutedForeground}
          name={icon}
        />
      )}
    </View>
  )
}
