import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { useColors } from "@/hooks/use-color"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { DISPLAY_TEXT_FONT_SCALE_CAP } from "@/lib/mobile-accessibility-layout"
import { cn } from "@/lib/utils"
import { View as RNView } from "react-native"
import type {
  MobileBottomTab,
  MobileBottomTabsProps,
} from "./bottom-tabs.types"
import { FilledTabIcon, hasFilledTabIcon } from "./filled-tab-icon"

const DOCK_LABEL_LARGE_TEXT_SCALE_CAP = 1.15

type MobileBottomTabItemProps = {
  haptic: boolean
  index: number
  isActive: boolean
  labelStack: NonNullable<MobileBottomTabsProps["labelStack"]>
  onTabPress?: MobileBottomTabsProps["onTabPress"]
  showLabel: boolean
  showLabelOnActive: boolean
  tab: MobileBottomTab
  variant: NonNullable<MobileBottomTabsProps["variant"]>
}

export function MobileBottomTabItem({
  haptic,
  index,
  isActive,
  labelStack,
  onTabPress,
  showLabel,
  showLabelOnActive,
  tab,
  variant,
}: MobileBottomTabItemProps) {
  const colors = useColors()
  const largeTextLayout = useLargeTextLayout()
  const shouldShowLabel = showLabel || (showLabelOnActive && isActive)
  const isHorizontal = labelStack === "horizontal"
  const isReference = variant === "reference"
  const isOperationalDetail = variant === "operational-detail"
  const isAction = tab.kind === "action"
  const isOperationalNavigation = isOperationalDetail && !isAction
  const accessibilityRole = isAction ? "button" : "tab"
  const inactiveForeground = isReference
    ? colors.foreground
    : colors.mutedForeground

  return (
    <Pressable
      accessibilityLabel={tab.accessibilityLabel ?? tab.label}
      accessibilityRole={accessibilityRole}
      accessibilityState={{
        disabled: tab.disabled,
        selected: isAction ? undefined : isActive,
      }}
      allowOverflow={Boolean(tab.render) || (isOperationalDetail && isAction)}
      className={cn(
        "min-h-12 min-w-12 items-center justify-center active:opacity-85",
        // A full-width nav slot is wide, so a pill radius curves into its
        // label and clips descenders at large text ("Catalog").
        isOperationalNavigation ? "w-full rounded-2xl" : "rounded-full",
        largeTextLayout && !isAction && "min-h-14",
      )}
      disabled={tab.disabled}
      haptic={haptic && !tab.disabled ? "selection" : false}
      href={tab.disabled ? undefined : tab.href}
      onPress={
        tab.disabled
          ? undefined
          : () => {
              tab.onPress?.()
              onTabPress?.(tab, { active: isActive, index })
            }
      }
      testID={tab.testID}
      transition={!isOperationalDetail}
    >
      {tab.render ? (
        tab.render({ active: isActive })
      ) : isOperationalDetail && isAction ? (
        <RNView
          style={{
            alignItems: "center",
            backgroundColor: colors.primary,
            borderRadius: 26,
            height: 52,
            justifyContent: "center",
            opacity: tab.disabled ? 0.45 : 1,
            width: 52,
          }}
          testID="operational-bottom-tab-action"
        >
          <Icon
            className="size-[28px]"
            color={colors.primaryForeground}
            name={tab.icon}
            strokeWidth={1.6}
          />
        </RNView>
      ) : isOperationalDetail ? (
        <RNView
          style={{
            alignItems: "center",
            gap: 5,
            justifyContent: "center",
            minHeight: largeTextLayout ? 60 : 44,
            minWidth: 44,
            opacity: tab.disabled ? 0.45 : 1,
          }}
          testID={`operational-bottom-tab-${tab.label.toLowerCase().replaceAll(" ", "-")}`}
        >
          {/* Fill mode: the active tab's icon turns solid; idle tabs stay outlines. */}
          {(isActive || tab.icon === "Warehouse" || tab.icon === "more") &&
          hasFilledTabIcon(tab.icon) ? (
            <FilledTabIcon
              active={isActive}
              color={isActive ? colors.primary : colors.mutedForeground}
              cutoutColor={colors.background}
              name={tab.icon}
            />
          ) : (
            <Icon
              className="size-[25px]"
              color={isActive ? colors.primary : colors.mutedForeground}
              name={tab.icon}
            />
          )}
          {/* Five slots share the dock, so a slot is about 68pt wide: a label
              at the display cap overflows into its neighbours and two lines
              push the icon out of the dock. Large text keeps one line just
              above normal size, shrinking a little for a long label. */}
          <Text
            adjustsFontSizeToFit
            maxFontSizeMultiplier={
              largeTextLayout
                ? DOCK_LABEL_LARGE_TEXT_SCALE_CAP
                : DISPLAY_TEXT_FONT_SCALE_CAP
            }
            minimumFontScale={largeTextLayout ? 0.85 : 0.9}
            numberOfLines={1}
            style={{
              color: isActive ? colors.primary : colors.mutedForeground,
              fontSize: 12,
              fontWeight: "600",
              lineHeight: 15,
              textAlign: "center",
              textAlignVertical: "center",
              width: "100%",
            }}
          >
            {tab.label}
          </Text>
        </RNView>
      ) : (
        <RNView
          style={{
            alignItems: "center",
            backgroundColor: isActive ? colors.primary : "transparent",
            borderRadius: 999,
            flexDirection: isHorizontal ? "row" : "column",
            gap: isHorizontal ? 4 : 2,
            justifyContent: "center",
            minHeight: isReference ? 38 : 40,
            minWidth: isActive ? (isReference ? 82 : 86) : 44,
            opacity: tab.disabled ? 0.45 : 1,
            paddingHorizontal: shouldShowLabel ? (isReference ? 12 : 13) : 0,
          }}
        >
          <Icon
            className={
              isActive
                ? isReference
                  ? "size-xs text-primary-foreground"
                  : "size-sm text-primary-foreground"
                : "size-sm"
            }
            color={isActive ? undefined : inactiveForeground}
            name={tab.icon}
          />
          {shouldShowLabel ? (
            <Text
              className={
                isActive
                  ? isReference
                    ? "text-xs font-bold text-primary-foreground"
                    : "text-xs font-extrabold text-primary-foreground"
                  : isReference
                    ? "text-xs font-bold text-foreground"
                    : "text-xs font-bold text-muted-foreground"
              }
              maxFontSizeMultiplier={DISPLAY_TEXT_FONT_SCALE_CAP}
              numberOfLines={largeTextLayout ? 2 : 1}
            >
              {tab.label}
            </Text>
          ) : null}
        </RNView>
      )}
    </Pressable>
  )
}
