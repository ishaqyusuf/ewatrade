import { LAGOON_MOTION } from "@/lib/design-foundation"
import { type StepDirection, stepDirection } from "@/lib/step-motion"
import { type ReactNode, useMemo, useRef } from "react"
import type { StyleProp, ViewStyle } from "react-native"
import Animated, {
  Easing,
  FadeInLeft,
  FadeInRight,
  FadeOut,
  ReduceMotion,
  useReducedMotion,
} from "react-native-reanimated"

/**
 * Animates an in-screen workflow step change (Workshop
 * mobile/order-step-motion 01 v2). Each step is its own keyed view: the
 * leaving step unmounts from React at once, so its controls can't submit
 * while its snapshot fades, and the entering step drifts in from the
 * direction of travel. Keep step state in the owning model so input survives.
 * The first step appears without its own motion.
 *
 * Pass `direction` when the caller remounts this component on every step
 * (it can't remember the previous step itself).
 */
export function StepTransition<T extends string | number>({
  step,
  order,
  direction: explicit,
  style = { flex: 1 },
  children,
}: {
  step: T
  order: readonly T[]
  direction?: StepDirection
  style?: StyleProp<ViewStyle>
  children: ReactNode
}) {
  const reduceMotion = useReducedMotion()
  const previous = useRef(step)
  const remembered = useRef<StepDirection>("none")
  if (previous.current !== step) {
    remembered.current = stepDirection(order, previous.current, step)
    previous.current = step
  }
  const enter = explicit ?? remembered.current
  const entering = useMemo(() => {
    if (reduceMotion || enter === "none") return undefined
    const forward = enter === "forward"
    return (forward ? FadeInRight : FadeInLeft)
      .duration(forward ? LAGOON_MOTION.enterMs : LAGOON_MOTION.returnMs)
      .easing(Easing.out(Easing.cubic))
      .withInitialValues({
        opacity: 0,
        transform: [
          {
            translateX: forward
              ? LAGOON_MOTION.enterOffset
              : -LAGOON_MOTION.enterOffset,
          },
        ],
      })
      .reduceMotion(ReduceMotion.System)
  }, [enter, reduceMotion])
  const exiting = useMemo(
    () =>
      reduceMotion
        ? undefined
        : FadeOut.duration(LAGOON_MOTION.returnMs)
            .easing(Easing.out(Easing.cubic))
            .reduceMotion(ReduceMotion.System),
    [reduceMotion],
  )
  return (
    <Animated.View
      entering={entering}
      exiting={exiting}
      key={String(step)}
      style={style}
    >
      {children}
    </Animated.View>
  )
}
