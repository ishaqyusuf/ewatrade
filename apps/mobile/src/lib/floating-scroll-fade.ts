import { useEffect } from "react"
import {
  Easing,
  interpolate,
  makeMutable,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated"
import { create } from "zustand"

/**
 * Floating bottom chrome (the search FAB, create FABs, step actions, scroll to
 * top) dims while the focused screen's list scrolls and comes back once it
 * rests, so the content underneath stays readable. Owner reference recording,
 * 6 Dec 2026. One value is shared by the whole app: only the focused screen
 * scrolls, and a screen resets it when it loses focus.
 */
export const floatingScrollActivity = makeMutable(0)

/** Opacity of floating bottom chrome while the list moves. */
export const FLOATING_SCROLL_OPACITY = 0.32
const FADE_OUT_MS = 140
const FADE_IN_MS = 260
/** How long the list must stay still before the chrome returns. */
const REST_DELAY_MS = 240

let active = false
let restTimer: ReturnType<typeof setTimeout> | undefined
let reduceMotion = false

function settle() {
  active = false
  restTimer = undefined
  floatingScrollActivity.value = reduceMotion
    ? 0
    : withTiming(0, {
        duration: FADE_IN_MS,
        easing: Easing.out(Easing.cubic),
      })
}

/** Call from a list's onScroll; cheap enough for every scroll event. */
export function noteFloatingScroll() {
  if (!active) {
    active = true
    floatingScrollActivity.value = reduceMotion
      ? 1
      : withTiming(1, {
          duration: FADE_OUT_MS,
          easing: Easing.out(Easing.quad),
        })
  }
  if (restTimer) clearTimeout(restTimer)
  restTimer = setTimeout(settle, REST_DELAY_MS)
}

/**
 * Composes noteFloatingScroll with a list's own onScroll handler. Without one
 * it returns noteFloatingScroll itself.
 */
export function withFloatingScroll<Event>(
  onScroll?: ((event: Event) => void) | null,
): (event: Event) => void {
  if (!onScroll) return noteFloatingScroll
  return (event) => {
    noteFloatingScroll()
    onScroll(event)
  }
}

/** Brings the chrome back at once, e.g. when a screen loses focus. */
export function resetFloatingScroll() {
  if (restTimer) clearTimeout(restTimer)
  restTimer = undefined
  active = false
  floatingScrollActivity.value = 0
}

/**
 * The animated style every floating bottom element applies. Pass
 * `enabled = false` while the element is in use (an open search field), so
 * it never dims under the user's finger.
 */
export function useFloatingScrollFade(enabled = true) {
  const reduced = useReducedMotion()
  const on = useSharedValue(enabled ? 1 : 0)
  useEffect(() => {
    reduceMotion = reduced
  }, [reduced])
  useEffect(() => {
    on.value = enabled ? 1 : 0
  }, [enabled, on])
  return useAnimatedStyle(() => ({
    opacity: interpolate(
      floatingScrollActivity.value * on.value,
      [0, 1],
      [1, FLOATING_SCROLL_OPACITY],
    ),
  }))
}

/**
 * Whether a bottom search on the focused screen is open. While it is, the
 * screen's right FAB steps aside so the field can take the full row, as in
 * the reference recording (the open field's close button takes its place).
 */
export const useFloatingSearchOpen = create<{
  openCount: number
  open: () => () => void
}>((set) => ({
  openCount: 0,
  open: () => {
    set((state) => ({ openCount: state.openCount + 1 }))
    let closed = false
    return () => {
      if (closed) return
      closed = true
      set((state) => ({ openCount: Math.max(0, state.openCount - 1) }))
    }
  },
}))
