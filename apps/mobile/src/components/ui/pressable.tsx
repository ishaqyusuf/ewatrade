import { useColors } from "@/hooks/use-color"
import { cn } from "@/lib/utils"
import { hexToRgba } from "@ewatrade/utils/colors"
import * as Haptics from "expo-haptics"
import { type LinkProps, useRouter } from "expo-router"
import {
  Pressable as BasePressable,
  type PressableProps as BasePressableProps,
  Platform,
} from "react-native"
import { useReducedMotion } from "react-native-reanimated"

type Props = BasePressableProps & {
  href?: LinkProps["href"]
  allowOverflow?: boolean
  haptic?: boolean | "selection"
  noRipple?: boolean
  rippleColor?: keyof ReturnType<typeof useColors>
  rippleOpacity?: number
  transition?: boolean
}

export function Pressable({
  children,
  className,
  href,
  allowOverflow,
  haptic,
  onPress,
  android_ripple,
  noRipple,
  rippleColor,
  rippleOpacity = 0.1,
  transition,
  ...props
}: Props) {
  const reduceMotion = useReducedMotion()
  const router = useRouter()
  const colors = useColors()
  return (
    <BasePressable
      className={cn(
        !allowOverflow ? "overflow-hidden" : undefined,
        className,
        !props.disabled && transition
          ? reduceMotion
            ? "active:opacity-[0.66]"
            : "active:opacity-[0.66] active:scale-[0.98] transition-all ease-out duration-[160ms] active:duration-[120ms]"
          : undefined,
      )}
      onPress={(event) => {
        if (haptic && !props.disabled) void triggerPressHaptic(haptic)
        onPress?.(event)
        if (href) router.push(href)
      }}
      android_ripple={
        noRipple || props.disabled
          ? undefined
          : {
              color: hexToRgba(
                colors?.[rippleColor || "primary"],
                rippleOpacity,
              ),
              foreground: true,
              ...android_ripple,
            }
      }
      {...props}
    >
      {children}
    </BasePressable>
  )
}

async function triggerPressHaptic(haptic: true | "selection") {
  try {
    if (haptic === "selection") {
      if (Platform.OS === "android") {
        await Haptics.performAndroidHapticsAsync(
          Haptics.AndroidHaptics.Virtual_Key,
        )
      } else {
        await Haptics.selectionAsync()
      }
    } else {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    }
  } catch {
    // Haptic support is optional; a feedback failure must not interrupt the press.
  }
}
