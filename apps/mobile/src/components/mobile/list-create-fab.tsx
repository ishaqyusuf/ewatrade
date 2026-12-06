import { Icon, type IconKeys } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { useColors } from "@/hooks/use-color"
import { animateDock } from "@/lib/dock-motion"
import {
  useFloatingScrollFade,
  useFloatingSearchOpen,
} from "@/lib/floating-scroll-fade"
import { cn } from "@/lib/utils"
import { useEffect } from "react"
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { getListCreateFabBottom } from "./list-create-fab-model"

type ListCreateFabProps = {
  accessibilityLabel: string
  bottomOffset?: number
  disabled?: boolean
  dockHidden?: boolean
  icon?: IconKeys
  onPress: () => void
  sitsAboveDock?: boolean
  testID?: string
  tone?: "default" | "gold"
}

export function ListCreateFab({
  accessibilityLabel,
  bottomOffset = 0,
  disabled = false,
  dockHidden = false,
  icon = "Plus",
  onPress,
  sitsAboveDock = false,
  testID,
  tone = "default",
}: ListCreateFabProps) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const reduceMotion = useReducedMotion()
  const targetBottom = getListCreateFabBottom({
    bottomInset: insets.bottom,
    bottomOffset,
    dockHidden,
    sitsAboveDock,
  })
  const animatedBottom = useSharedValue(targetBottom)
  // An open bottom search takes the row; its close button sits here instead.
  const searchOpen = useFloatingSearchOpen((state) => state.openCount > 0)
  const away = useSharedValue(searchOpen ? 1 : 0)
  const fadeStyle = useFloatingScrollFade()

  useEffect(() => {
    away.value = reduceMotion
      ? searchOpen
        ? 1
        : 0
      : withTiming(searchOpen ? 1 : 0, {
          duration: searchOpen ? 140 : 220,
          easing: Easing.out(Easing.cubic),
        })
  }, [away, reduceMotion, searchOpen])

  useEffect(() => {
    // Same motion as the dock: down with the hide timing, up with its spring.
    animatedBottom.value = animateDock(
      targetBottom,
      targetBottom < animatedBottom.value,
      reduceMotion,
    )
  }, [animatedBottom, reduceMotion, targetBottom])

  const animatedStyle = useAnimatedStyle(() => ({
    bottom: animatedBottom.value,
    opacity: 1 - away.value,
    transform: [{ scale: 1 - away.value * 0.4 }],
  }))

  return (
    <Animated.View
      pointerEvents={searchOpen ? "none" : "box-none"}
      style={[
        {
          elevation: 10,
          position: "absolute",
          right: 20,
          shadowColor: colors.foreground,
          shadowOffset: { height: 5, width: 0 },
          shadowOpacity: 0.18,
          shadowRadius: 14,
          zIndex: 900,
        },
        animatedStyle,
      ]}
    >
      <Animated.View style={fadeStyle}>
        <Pressable
          accessibilityLabel={accessibilityLabel}
          accessibilityRole="button"
          accessibilityState={{ disabled }}
          className={cn(
            "size-14 items-center justify-center",
            tone === "gold"
              ? "rounded-[18px] bg-gold"
              : "rounded-full bg-primary",
            disabled && "opacity-45",
          )}
          disabled={disabled}
          haptic={!disabled}
          onPress={onPress}
          testID={testID}
          transition
        >
          <Icon
            className={
              tone === "gold"
                ? "size-[24px] text-gold-foreground"
                : "size-md text-primary-foreground"
            }
            name={icon}
          />
        </Pressable>
      </Animated.View>
    </Animated.View>
  )
}
