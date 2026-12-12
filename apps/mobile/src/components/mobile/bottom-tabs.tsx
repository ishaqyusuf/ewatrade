import { useColors } from "@/hooks/use-color"
import {
  DOCK_HIDDEN_SCALE,
  DOCK_OPACITY_INPUT,
  DOCK_OPACITY_OUTPUT,
  animateDock,
} from "@/lib/dock-motion"
import { useFloatingScrollFade } from "@/lib/floating-scroll-fade"
import { useEffect } from "react"
import { Platform, View as RNView } from "react-native"
import Animated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
} from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { MobileBottomTabItem } from "./bottom-tab-item"
import type { MobileBottomTabsProps } from "./bottom-tabs.types"
export type {
  MobileBottomTab,
  MobileBottomTabsProps,
} from "./bottom-tabs.types"

export function MobileBottomTabs({
  activeHref,
  activeLabel,
  floating = false,
  hideOnScroll = floating,
  haptic = true,
  isHidden = false,
  labelStack = "vertical",
  onTabPress,
  safeArea = true,
  showLabel = true,
  showLabelOnActive = false,
  tabs,
  variant = "default",
}: MobileBottomTabsProps) {
  const colors = useColors()

  const insets = useSafeAreaInsets()
  const isReference = variant === "reference"
  const isOperationalDetail = variant === "operational-detail"
  const scrollFade = useFloatingScrollFade(floating)
  const reduceMotion = useReducedMotion()
  const safeBottom = safeArea ? insets.bottom : 0
  const shouldHide = hideOnScroll && isHidden
  const hiddenProgress = useSharedValue(shouldHide ? 1 : 0)
  const hiddenTranslateY = isOperationalDetail
    ? Math.max(safeBottom + 96, 112)
    : floating
      ? Math.max(safeBottom + 76, 92)
      : Math.max(safeBottom + 72, 88)

  useEffect(() => {
    hiddenProgress.value = animateDock(
      shouldHide ? 1 : 0,
      shouldHide,
      reduceMotion,
    )
  }, [hiddenProgress, reduceMotion, shouldHide])

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      hiddenProgress.value,
      DOCK_OPACITY_INPUT,
      DOCK_OPACITY_OUTPUT,
    ),
    transform: [
      { translateY: hiddenProgress.value * hiddenTranslateY },
      {
        scale: isOperationalDetail
          ? interpolate(hiddenProgress.value, [0, 1], [1, DOCK_HIDDEN_SCALE])
          : 1,
      },
    ],
  }))
  const tabStates = tabs.map((tab, index) => ({
    index,
    isActive:
      tab.isActive ??
      (tab.label === activeLabel ||
        (activeHref !== undefined && tab.href === activeHref)),
    tab,
  }))

  const rowPadding = isOperationalDetail ? 8 : 12
  const raised = floating && !isOperationalDetail

  return (
    <Animated.View
      accessibilityElementsHidden={shouldHide}
      importantForAccessibility={shouldHide ? "no-hide-descendants" : "auto"}
      pointerEvents={shouldHide ? "none" : "box-none"}
      style={[
        floating
          ? {
              bottom: isOperationalDetail ? 0 : Math.max(safeBottom - 12, 6),
              left: isOperationalDetail ? 0 : 20,
              overflow: "visible",
              position: "absolute",
              right: isOperationalDetail ? 0 : 20,
            }
          : { overflow: "visible", width: "100%" },
        animatedStyle,
      ]}
    >
      <Animated.View
        style={[
          {
            backgroundColor: colors.background,
            borderColor: colors.border,
            borderRadius: raised ? 999 : 0,
            borderTopWidth: raised || isReference ? 0 : 1,
            elevation: raised ? (isReference ? 10 : 8) : 0,
            paddingBottom: isOperationalDetail
              ? Platform.OS === "ios"
                ? Math.max(0, safeBottom - 16)
                : safeBottom
              : raised
                ? 0
                : Math.max(safeBottom, 8),
            overflow: "visible",
            shadowColor: colors.foreground,
            shadowOffset: { height: raised ? 7 : 0, width: 0 },
            shadowOpacity: raised ? (isReference ? 0.14 : 0.08) : 0,
            shadowRadius: raised ? (isReference ? 16 : 12) : 0,
          },
          scrollFade,
        ]}
      >
        <RNView
          style={{
            alignItems: "center",
            flexDirection: "row",
            height: isOperationalDetail ? 70 : 56,
            overflow: "visible",
            paddingHorizontal: rowPadding,
            paddingVertical: isOperationalDetail ? 0 : 6,
          }}
        >
          {tabStates.map(({ index, isActive, tab }) => (
            <RNView
              key={tab.label}
              style={{
                alignItems: getTabSlotAlignment(
                  index,
                  tabs.length,
                  isOperationalDetail,
                ),
                flexBasis: `${100 / tabs.length}%`,
                flexGrow: 0,
                flexShrink: 0,
                justifyContent: "center",
                minHeight: 44,
                overflow: "visible",
                zIndex: tab.kind === "action" || tab.render ? 20 : 1,
              }}
            >
              <MobileBottomTabItem
                haptic={haptic}
                isActive={isActive}
                labelStack={labelStack}
                onTabPress={onTabPress}
                index={index}
                showLabel={showLabel}
                showLabelOnActive={showLabelOnActive}
                tab={tab}
                variant={variant}
              />
            </RNView>
          ))}
        </RNView>
      </Animated.View>
    </Animated.View>
  )
}

function getTabSlotAlignment(
  index: number,
  tabCount: number,
  isOperationalDetail: boolean,
) {
  if (isOperationalDetail || tabCount !== 3) return "center"
  if (index === 0) return "flex-start"
  if (index === tabCount - 1) return "flex-end"
  return "center"
}
