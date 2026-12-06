import {
  type SearchTrailingAction,
  useFloatingSurface,
} from "@/components/mobile/floating-search-field"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input-2"
import { Pressable } from "@/components/ui/pressable"
import { useColorScheme } from "@/hooks/use-color"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { useFloatingSearchOpen } from "@/lib/floating-scroll-fade"
import { cn } from "@/lib/utils"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { type TextInput, View } from "react-native"
import { KeyboardEvents } from "react-native-keyboard-controller"
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated"

/** Gap between the search circle (or open field) and its neighbour. */
const ROW_GAP = 10

export type FloatingSearchFabProps = {
  accessibilityLabel: string
  autoFocus?: boolean
  /** false keeps the field open (a screen that is only a search). */
  collapsible?: boolean
  editable?: boolean
  focusRequest?: number
  maxLength?: number
  onChangeText: (value: string) => void
  onFocusChange: (focused: boolean) => void
  /** Reports whether the field is open, e.g. to keep it opaque while used. */
  onOpenChange?: (open: boolean) => void
  placeholder: string
  testID?: string
  /** One tool beside the circle (Scan); it moves inside the open empty field. */
  trailingAction?: SearchTrailingAction
  /** Step actions sharing the row; they fade out while the field is open. */
  trailing?: ReactNode
  value: string
}

/**
 * The bottom-left search FAB from the owner's reference recording (6 Dec 2026):
 * a round search button that grows from the left edge into the full search
 * field, with a close button taking the right FAB's place. Clearing and
 * leaving the field, or pressing close, folds it back into the circle.
 */
export function FloatingSearchFab({
  accessibilityLabel,
  autoFocus = false,
  collapsible = true,
  editable = true,
  focusRequest,
  maxLength,
  onChangeText,
  onFocusChange,
  onOpenChange,
  placeholder,
  testID,
  trailingAction,
  trailing,
  value,
}: FloatingSearchFabProps) {
  const { colorScheme } = useColorScheme()
  const dark = colorScheme === "dark"
  const largeText = useLargeTextLayout()
  const reduceMotion = useReducedMotion()
  const size = largeText ? 64 : 52
  const inputRef = useRef<TextInput>(null)
  const [focused, setFocused] = useState(false)
  const [requestedOpen, setRequestedOpen] = useState(autoFocus)
  const [rowWidth, setRowWidth] = useState(0)
  const open = !collapsible || requestedOpen || value.length > 0
  const surface = useFloatingSurface(focused)
  const closeSurface = useFloatingSurface()
  const progress = useSharedValue(open ? 1 : 0)
  const openFloatingSearch = useFloatingSearchOpen((state) => state.open)
  const onOpenChangeRef = useRef(onOpenChange)
  onOpenChangeRef.current = onOpenChange

  useEffect(() => {
    progress.value = reduceMotion
      ? open
        ? 1
        : 0
      : open
        ? withSpring(1, {
            damping: 24,
            mass: 0.85,
            overshootClamping: true,
            stiffness: 260,
          })
        : withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) })
    onOpenChangeRef.current?.(open)
    // The screen's right FAB steps aside only for a field that can close.
    if (open && collapsible) return openFloatingSearch()
  }, [collapsible, open, openFloatingSearch, progress, reduceMotion])

  // Android's back gesture closes the keyboard but leaves the field focused.
  useEffect(() => {
    if (!focused) return
    const subscription = KeyboardEvents.addListener("keyboardDidHide", () =>
      inputRef.current?.blur(),
    )
    return () => subscription.remove()
  }, [focused])

  useEffect(() => {
    if (!focusRequest) return
    setRequestedOpen(true)
    // A closing full-screen modal (the scanner) takes focus back; wait it out.
    const timer = setTimeout(() => inputRef.current?.focus(), 450)
    return () => clearTimeout(timer)
  }, [focusRequest])

  // Focus once the open field has rendered (an uneditable field ignores
  // focus on Android), so the keyboard rises with the growth.
  const focusOnOpen = useRef(false)
  useEffect(() => {
    if (!open || !focusOnOpen.current) return
    focusOnOpen.current = false
    inputRef.current?.focus()
  }, [open])

  // autoFocus opens the field at once but focuses only once the row has laid
  // out: a field focused at width 0 inside a horizontal pager makes Android
  // scroll the pager to reveal it, and an unsized field ignores focus (found
  // on halaal's Contributions › Record payment, 6 Dec 2026).
  const pendingAutoFocus = useRef(autoFocus)
  useEffect(() => {
    if (!pendingAutoFocus.current || rowWidth <= 0) return
    pendingAutoFocus.current = false
    // Wait out the screen's opening transition too: Android ignores a focus
    // sent mid-push, so Global Search opened without its keyboard. Not
    // cancelled by a later width change; the ref is null once unmounted.
    setTimeout(() => inputRef.current?.focus(), 450)
  }, [rowWidth])

  const expand = () => {
    focusOnOpen.current = true
    setRequestedOpen(true)
  }
  const collapse = () => {
    if (value) onChangeText("")
    setRequestedOpen(false)
    inputRef.current?.blur()
  }

  const openWidth = Math.max(
    size,
    rowWidth - (collapsible ? size + ROW_GAP : 0),
  )
  const fieldStyle = useAnimatedStyle(() => ({
    width: interpolate(progress.value, [0, 1], [size, openWidth]),
  }))
  const inputStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.35, 1], [0, 1], "clamp"),
  }))
  const closeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.4, 1], [0, 1], "clamp"),
    transform: [{ scale: interpolate(progress.value, [0, 1], [0.6, 1]) }],
  }))
  const trailingStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.5], [1, 0], "clamp"),
  }))

  const showClear = open && Boolean(value) && editable
  const showInnerTool =
    open && Boolean(trailingAction) && !value && editable && focused
  const showOuterTool = Boolean(trailingAction) && !open && editable

  return (
    <View
      onLayout={(event) => setRowWidth(event.nativeEvent.layout.width)}
      pointerEvents="box-none"
      style={{
        alignItems: "center",
        flexDirection: "row",
        gap: ROW_GAP,
        minHeight: size,
      }}
      testID={testID ? `${testID}-row` : undefined}
    >
      {/* Room the absolute field covers; neighbours start after it. */}
      <View pointerEvents="none" style={{ height: size, width: size }} />
      {showOuterTool && trailingAction ? (
        <View style={{ ...closeSurface, height: size, width: size }}>
          <Pressable
            accessibilityLabel={trailingAction.accessibilityLabel}
            accessibilityRole="button"
            className="size-full items-center justify-center rounded-full"
            haptic
            onPress={trailingAction.onPress}
            testID={trailingAction.testID}
          >
            <Icon
              className="size-[20px] text-foreground"
              name={trailingAction.icon}
            />
          </Pressable>
        </View>
      ) : null}
      {trailing ? (
        <Animated.View
          pointerEvents={open ? "none" : "box-none"}
          style={[{ flex: 1, minWidth: 0 }, trailingStyle]}
        >
          {trailing}
        </Animated.View>
      ) : (
        <View pointerEvents="none" style={{ flex: 1 }} />
      )}

      <Animated.View
        style={[
          {
            ...surface,
            alignItems: "center",
            bottom: 0,
            flexDirection: "row",
            height: size,
            left: 0,
            overflow: "hidden",
            position: "absolute",
          },
          fieldStyle,
        ]}
      >
        <Pressable
          accessibilityElementsHidden={open}
          accessibilityLabel={accessibilityLabel}
          accessibilityRole="button"
          disabled={open}
          haptic
          importantForAccessibility={open ? "no-hide-descendants" : "auto"}
          onPress={expand}
          // Style only: react-native-css drops className beside a style.
          style={{
            alignItems: "center",
            height: "100%",
            justifyContent: "center",
            width: size - 2,
          }}
          testID={testID}
        >
          <Icon
            className={cn(
              "size-[20px]",
              open ? "text-muted-foreground" : "text-foreground",
              !editable && "opacity-50",
            )}
            name="Search"
          />
        </Pressable>
        <Animated.View
          accessibilityElementsHidden={!open}
          importantForAccessibility={open ? "auto" : "no-hide-descendants"}
          pointerEvents={open ? "auto" : "none"}
          style={[
            {
              alignItems: "center",
              flex: 1,
              flexDirection: "row",
              gap: 8,
              minWidth: 0,
              paddingRight: showClear || showInnerTool ? 7 : 16,
            },
            inputStyle,
          ]}
        >
          <Input
            accessibilityLabel={accessibilityLabel}
            autoCapitalize="none"
            autoCorrect={false}
            className={cn(largeText ? "h-16" : "h-[50px]", "text-base")}
            editable={editable}
            expand
            maxLength={maxLength}
            numberOfLines={1}
            onBlur={() => {
              setFocused(false)
              onFocusChange(false)
              if (!value.trim()) setRequestedOpen(false)
            }}
            onChangeText={onChangeText}
            onFocus={() => {
              setRequestedOpen(true)
              setFocused(true)
              onFocusChange(true)
            }}
            placeholder={placeholder}
            ref={inputRef}
            returnKeyType="search"
            unstyled
            value={value}
          />
          {showClear ? (
            <Pressable
              accessibilityLabel="Clear search"
              accessibilityRole="button"
              className={cn(
                "size-9 items-center justify-center rounded-full",
                dark ? "bg-border" : "bg-muted",
              )}
              haptic
              hitSlop={6}
              onPress={() => onChangeText("")}
            >
              <Icon className="size-xs text-foreground" name="X" />
            </Pressable>
          ) : null}
          {showInnerTool && trailingAction ? (
            <Pressable
              accessibilityLabel={trailingAction.accessibilityLabel}
              accessibilityRole="button"
              className="size-10 items-center justify-center rounded-full bg-accent"
              haptic
              hitSlop={6}
              onPress={trailingAction.onPress}
            >
              <Icon
                className="size-[20px] text-accent-foreground"
                name={trailingAction.icon}
              />
            </Pressable>
          ) : null}
        </Animated.View>
      </Animated.View>

      {collapsible ? (
        <Animated.View
          pointerEvents={open ? "auto" : "none"}
          style={[
            {
              ...closeSurface,
              bottom: 0,
              height: size,
              position: "absolute",
              right: 0,
              width: size,
            },
            closeStyle,
          ]}
        >
          <Pressable
            accessibilityElementsHidden={!open}
            accessibilityLabel="Close search"
            accessibilityRole="button"
            className="size-full items-center justify-center rounded-full"
            haptic
            importantForAccessibility={open ? "auto" : "no-hide-descendants"}
            onPress={collapse}
            testID={testID ? `${testID}-close` : undefined}
          >
            <Icon className="size-[20px] text-foreground" name="X" />
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  )
}
