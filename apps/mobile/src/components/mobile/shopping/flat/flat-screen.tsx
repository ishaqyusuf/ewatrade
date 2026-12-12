import { Icon, type IconKeys } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { type ReactNode, useState } from "react"
import { ScrollView, View } from "react-native"
import {
  KeyboardAwareScrollView,
  KeyboardStickyView,
} from "react-native-keyboard-controller"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { FlatActionBar } from "./flat-blocks"
import { useFlatColors } from "./flat-colors"

/**
 * 44pt plain icon button (Workshop `.f-ib`): no circle fill, a soft square
 * behind it while pressed, and an optional count badge.
 */
export function FlatIconButton({
  icon,
  label,
  onPress,
  badge,
  disabled,
  testID,
}: {
  icon: IconKeys
  label: string
  onPress: () => void
  badge?: number
  disabled?: boolean
  testID?: string
}) {
  const colors = useFlatColors()
  return (
    <Pressable
      accessibilityLabel={badge ? `${label}, ${badge}` : label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      className="size-11 rounded-xl"
      disabled={disabled}
      haptic
      hitSlop={4}
      onPress={onPress}
      rippleColor="foreground"
      testID={testID}
    >
      {({ pressed }) => (
        <View
          style={{
            alignItems: "center",
            backgroundColor: pressed ? colors.muted : "transparent",
            borderRadius: 12,
            height: 44,
            justifyContent: "center",
            opacity: disabled ? 0.4 : 1,
            width: 44,
          }}
        >
          <Icon className="size-[22px]" color={colors.foreground} name={icon} />
          {badge ? (
            <View
              style={{
                alignItems: "center",
                backgroundColor: colors.gold,
                borderRadius: 9,
                height: 18,
                justifyContent: "center",
                minWidth: 18,
                paddingHorizontal: 5,
                position: "absolute",
                right: 2,
                top: 4,
              }}
            >
              <Text className="text-[11px] font-extrabold tabular-nums [-rn-line-height:14] text-gold-foreground">
                {badge}
              </Text>
            </View>
          ) : null}
        </View>
      )}
    </Pressable>
  )
}

/**
 * Pushed-screen top bar (Workshop `.f-bar`): plain back or close icon on the
 * left, a centred title with an optional grey line, and a 44pt right slot.
 */
export function FlatTopBar({
  title,
  sub,
  kind = "back",
  closeLabel,
  onClose,
  trailing,
}: {
  title: string
  sub?: ReactNode
  kind?: "back" | "close"
  closeLabel: string
  onClose: () => void
  trailing?: ReactNode
}) {
  const largeText = useLargeTextLayout()
  return (
    <View
      style={{
        alignItems: "center",
        flexDirection: "row",
        gap: 4,
        paddingBottom: 8,
        paddingHorizontal: 8,
        paddingTop: 2,
      }}
    >
      <FlatIconButton
        icon={kind === "back" ? "ChevronLeft" : "X"}
        label={closeLabel}
        onPress={onClose}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          accessibilityRole="header"
          className="text-center text-[17px] font-extrabold tracking-tight [-rn-line-height:22] text-foreground"
          numberOfLines={largeText ? 2 : 1}
        >
          {title}
        </Text>
        {typeof sub === "string" ? (
          <Text
            className="text-center text-[14px] font-medium [-rn-line-height:20] text-muted-foreground"
            numberOfLines={1}
          >
            {sub}
          </Text>
        ) : sub ? (
          <View style={{ alignItems: "center" }}>{sub}</View>
        ) : null}
      </View>
      {trailing ?? <View style={{ height: 44, width: 44 }} />}
    </View>
  )
}

/**
 * Flat Shopping screen: one surface, a flat top bar (or a custom header),
 * a full-width body (rows bring their own 18pt gutter) and an optional docked
 * action bar. `keyboard` makes the body and the action bar ride the keyboard.
 */
export function FlatScreen({
  title,
  sub,
  kind = "back",
  closeLabel = "Back",
  onClose,
  trailing,
  header,
  footer,
  keyboard = false,
  scroll = true,
  children,
  testID,
}: {
  title?: string
  sub?: ReactNode
  kind?: "back" | "close"
  closeLabel?: string
  onClose?: () => void
  trailing?: ReactNode
  /** In place of the top bar (a home header). */
  header?: ReactNode
  footer?: ReactNode
  keyboard?: boolean
  /** Off for screens that lay out their own fixed regions (camera docks). */
  scroll?: boolean
  children: ReactNode
  testID?: string
}) {
  const colors = useFlatColors()
  const insets = useSafeAreaInsets()
  const [footerHeight, setFooterHeight] = useState(0)
  const bodyStyle = {
    flexGrow: 1,
    paddingBottom: footer ? 24 : insets.bottom + 24,
  }
  return (
    <View
      style={{
        backgroundColor: colors.surface,
        flex: 1,
        paddingTop: insets.top + 6,
      }}
      testID={testID}
    >
      {header ??
        (title !== undefined && onClose ? (
          <FlatTopBar
            closeLabel={closeLabel}
            kind={kind}
            onClose={onClose}
            sub={sub}
            title={title}
            trailing={trailing}
          />
        ) : null)}
      {!scroll ? (
        <View style={{ flex: 1 }}>{children}</View>
      ) : keyboard ? (
        <KeyboardAwareScrollView
          bottomOffset={(footer ? footerHeight : 0) + 16}
          contentContainerStyle={bodyStyle}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </KeyboardAwareScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={bodyStyle}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      )}
      {footer ? (
        <KeyboardStickyView
          enabled={keyboard}
          offset={{ closed: 0, opened: insets.bottom }}
        >
          <View
            onLayout={(event) =>
              setFooterHeight(event.nativeEvent.layout.height)
            }
          >
            <FlatActionBar>{footer}</FlatActionBar>
          </View>
        </KeyboardStickyView>
      ) : null}
    </View>
  )
}

/** Blank flat surface while a Shopping screen's data loads. */
export function FlatWaiting() {
  const colors = useFlatColors()
  return <View style={{ backgroundColor: colors.surface, flex: 1 }} />
}

/**
 * Home header (Workshop `.f-shead`): an avatar or logo, a large left-aligned
 * title over a grey line, and plain icon buttons on the right.
 */
export function FlatHomeHeader({
  title,
  sub,
  lead,
  trailing,
}: {
  title: string
  sub?: string
  lead?: ReactNode
  trailing?: ReactNode
}) {
  return (
    <View
      style={{
        alignItems: "center",
        flexDirection: "row",
        gap: 6,
        paddingBottom: 10,
        paddingLeft: 14,
        paddingRight: 8,
        paddingTop: 4,
      }}
    >
      <View
        style={{
          alignItems: "center",
          flex: 1,
          flexDirection: "row",
          gap: 10,
          minHeight: 48,
          minWidth: 0,
        }}
      >
        {lead}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            accessibilityRole="header"
            className="text-[18px] font-extrabold tracking-[-0.36px] [-rn-line-height:23] text-foreground"
            numberOfLines={1}
          >
            {title}
          </Text>
          {sub ? (
            <Text
              className="text-[14px] [-rn-line-height:20] text-muted-foreground"
              numberOfLines={1}
            >
              {sub}
            </Text>
          ) : null}
        </View>
      </View>
      {trailing}
    </View>
  )
}
