import { Pressable } from "@/components/ui/pressable"
import { useColors } from "@/hooks/use-color"
import { LAGOON } from "@/lib/brand-theme"

import { useEffect } from "react"
import type { PressableProps } from "react-native"
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated"

type SwitchProps = Omit<PressableProps, "onPress" | "children"> & {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  /** Kept for call-site compatibility; the switch is sized by the design. */
  className?: string
}

const TRACK_WIDTH = 50
const TRACK_HEIGHT = 30
const THUMB = 24
const TRAVEL = TRACK_WIDTH - THUMB - 6

/**
 * A 50×30 switch drawn with explicit styles. The @rn-primitives switch relied
 * on className inside a node_modules Pressable, which NativeWind does not
 * style, so it collapsed to nothing on Android.
 */
function Switch({
  checked,
  onCheckedChange,
  disabled,
  className: _className,
  ...props
}: SwitchProps) {
  const colors = useColors()
  const offset = useSharedValue(checked ? TRAVEL : 0)
  useEffect(() => {
    offset.value = withTiming(checked ? TRAVEL : 0, {
      duration: 160,
      reduceMotion: ReduceMotion.System,
    })
  }, [checked, offset])
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.value }],
  }))
  return (
    <Pressable
      allowOverflow
      haptic="selection"
      noRipple
      accessibilityRole="switch"
      accessibilityState={{ checked, disabled: Boolean(disabled) }}
      disabled={disabled}
      hitSlop={10}
      onPress={() => onCheckedChange(!checked)}
      style={{
        backgroundColor: checked ? colors.primary : colors.mutedForeground,
        borderRadius: 999,
        height: TRACK_HEIGHT,
        justifyContent: "center",
        opacity: disabled ? 0.36 : 1,
        paddingHorizontal: 3,
        width: TRACK_WIDTH,
      }}
      {...props}
    >
      <Animated.View
        style={[
          {
            backgroundColor: checked
              ? colors.primaryForeground
              : LAGOON.light.paper,
            borderRadius: 999,
            height: THUMB,
            width: THUMB,
          },
          thumbStyle,
        ]}
      />
    </Pressable>
  )
}

export { Switch }
