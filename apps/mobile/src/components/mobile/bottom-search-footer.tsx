import { FloatingSearchFab } from "@/components/mobile/floating-search-fab"
import type { SearchTrailingAction } from "@/components/mobile/floating-search-field"
import { useColors } from "@/hooks/use-color"
import {
  DOCK_OPACITY_INPUT,
  DOCK_OPACITY_OUTPUT,
  animateDock,
} from "@/lib/dock-motion"
import { useFloatingScrollFade } from "@/lib/floating-scroll-fade"
import { shouldShowListSearch } from "@/lib/list-pagination"
import { useOperationalModeStore } from "@/store/operationalModeStore"
import type { ReactNode } from "react"
import { useEffect, useRef, useState } from "react"
import { View } from "react-native"
import { KeyboardStickyView } from "react-native-keyboard-controller"
import Animated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
} from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"

export type BottomSearchFooterProps = {
  accessibilityLabel: string
  alwaysShowSearch?: boolean
  autoFocus?: boolean
  bottomOffset?: number
  /** Floating search only: a small note above the search row (a sale total).
   * It hides while the search is focused. */
  caption?: ReactNode
  children?: ReactNode
  /** Optional step action card above the search row. */
  actionsAboveSearch?: boolean
  /** false keeps the search open as a full field (a screen that is only a
   * search). By default it rests as the bottom-left search FAB. */
  collapsible?: boolean
  /** Slides the footer down out of view (see useBottomSearchScroll). It stays
   * visible while the search is focused or has text. */
  hidden?: boolean
  includeSafeArea?: boolean
  editable?: boolean
  /** A Gorhom sheet already owns keyboard movement. Keep the same dock UI. */
  keyboardOwner?: "screen" | "sheet"
  position?: "absolute" | "relative"
  label?: string
  layout?: "inline" | "stacked"
  /** Raises the resting row (e.g. above the floating tab bar). It drops back
   * while the field is focused, when the keyboard owns the bottom edge. */
  lift?: number
  maxLength?: number
  localSearch?: boolean
  onChangeText: (value: string) => void
  /** Reports search focus, e.g. to fold the screen's top card (useSearchFold). */
  onFocusChange?: (focused: boolean) => void
  onHeightChange?: (height: number) => void
  placeholder: string
  /** See FloatingSearchField. */
  searchFocusRequest?: number
  searchTrailingAction?: SearchTrailingAction
  showDisabledOfflineSearch?: boolean
  searchVisible?: boolean
  testID?: string
  totalCount: number
  value: string
  /** action-bar: step actions floating on the page background, with a little
   * more room above them. Applies only when the footer shows no search; a
   * visible search always floats as a pill with no bar behind it. */
  variant?: "default" | "action-bar"
}

/** Space between the floating search and the safe-area bottom edge. */
export const FLOATING_SEARCH_GAP = 10

/** Gap between the open search field and the keyboard top. Measured from the
 * owner's reference recording (6 Dec 2026): 49px at 2.625x, about 18pt.
 * Before this the row kept its resting padding (safe area + 18) on top of
 * the keyboard, about 42pt on a gesture-nav Android phone. */
export const FLOATING_SEARCH_KEYBOARD_GAP = 18

/** Bottom padding that seats the 52pt search FAB on the same centre line as
 * a 56pt ListCreateFab (see getListCreateFabBottom). */
export function getFloatingSearchRowPadding(bottomInset: number) {
  return Math.max(bottomInset + 16, 24) + 2
}

export function BottomSearchFooter({
  accessibilityLabel,
  alwaysShowSearch = false,
  autoFocus = false,
  bottomOffset = 0,
  caption,
  children,
  actionsAboveSearch = false,
  collapsible = true,
  hidden = false,
  includeSafeArea = true,
  editable = true,
  keyboardOwner = "screen",
  position = "absolute",
  label = "Search",
  layout = "stacked",
  lift = 0,
  maxLength,
  localSearch = false,
  onChangeText,
  onFocusChange,
  onHeightChange,
  placeholder,
  searchFocusRequest,
  searchTrailingAction,
  searchVisible = true,
  showDisabledOfflineSearch = false,
  testID,
  totalCount,
  value,
  variant = "default",
}: BottomSearchFooterProps) {
  const insets = useSafeAreaInsets()
  const colors = useColors()
  const isOffline = useOperationalModeStore((state) => state.isOfflineMode)
  const paddingBottom = includeSafeArea ? Math.max(insets.bottom, 8) : 8
  const reduceMotion = useReducedMotion()
  const [focused, setFocused] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [height, setHeight] = useState(0)

  const effectiveSearchVisible =
    (!isOffline || localSearch || showDisabledOfflineSearch) &&
    searchVisible &&
    (alwaysShowSearch || shouldShowListSearch(totalCount))
  // A field that unmounts while focused never blurs, so only count focus
  // while the search is on screen.
  const searchFocused = focused && effectiveSearchVisible
  const shouldHide = hidden && !searchFocused && !value
  const hiddenProgress = useSharedValue(shouldHide ? 1 : 0)
  const liftValue = useSharedValue(lift)
  // An open field stays fully opaque; the resting row dims while lists move.
  const fadeStyle = useFloatingScrollFade(!searchFocused && !searchOpen)
  const onFocusChangeRef = useRef(onFocusChange)
  onFocusChangeRef.current = onFocusChange

  useEffect(() => {
    hiddenProgress.value = animateDock(
      shouldHide ? 1 : 0,
      shouldHide,
      reduceMotion,
    )
  }, [hiddenProgress, reduceMotion, shouldHide])

  useEffect(() => {
    const target = searchFocused ? 0 : lift
    liftValue.value = animateDock(
      target,
      target < liftValue.value,
      reduceMotion,
    )
  }, [lift, liftValue, reduceMotion, searchFocused])

  useEffect(() => {
    onFocusChangeRef.current?.(searchFocused)
  }, [searchFocused])
  useEffect(() => () => onFocusChangeRef.current?.(false), [])

  const slideStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      hiddenProgress.value,
      DOCK_OPACITY_INPUT,
      DOCK_OPACITY_OUTPUT,
    ),
    transform: [
      {
        translateY: hiddenProgress.value * (height + 12) - liftValue.value,
      },
    ],
  }))

  useEffect(() => {
    if (!localSearch && !showDisabledOfflineSearch && isOffline && value)
      onChangeText("")
  }, [isOffline, localSearch, onChangeText, value, showDisabledOfflineSearch])

  if (!children && !effectiveSearchVisible) return null

  const onLayout = (event: {
    nativeEvent: { layout: { height: number } }
  }) => {
    setHeight(event.nativeEvent.layout.height)
    onHeightChange?.(event.nativeEvent.layout.height)
  }

  const searchRowPadding = includeSafeArea
    ? getFloatingSearchRowPadding(insets.bottom)
    : 8 + FLOATING_SEARCH_GAP
  const FooterContainer = keyboardOwner === "sheet" ? View : KeyboardStickyView
  return (
    <FooterContainer
      {...(keyboardOwner === "screen"
        ? {
            offset: {
              closed: -bottomOffset,
              // The row's resting padding already lifts it off the bottom
              // edge; with the keyboard up, keep only the reference gap.
              opened: effectiveSearchVisible
                ? searchRowPadding - FLOATING_SEARCH_KEYBOARD_GAP
                : 0,
            },
          }
        : {})}
      pointerEvents="box-none"
      style={{
        bottom: 0,
        left: 0,
        position,
        right: 0,
        zIndex: 20,
      }}
      testID="bottom-search-footer"
    >
      {effectiveSearchVisible ? (
        // Floating search: the bottom-left search FAB (or its open field) and
        // any step action float over the list with no bar behind them, so
        // touches around them reach the list.
        <Animated.View
          onLayout={onLayout}
          pointerEvents={shouldHide ? "none" : "box-none"}
          style={[
            {
              gap: 10,
              paddingBottom: searchRowPadding,
              paddingHorizontal: 20,
            },
            slideStyle,
          ]}
        >
          <Animated.View
            pointerEvents="box-none"
            style={[{ gap: 10 }, fadeStyle]}
          >
            {caption && !searchFocused ? (
              <View className="items-end" pointerEvents="none">
                {caption}
              </View>
            ) : null}
            {children && (actionsAboveSearch || layout === "stacked") ? (
              <View
                className="gap-2.5"
                pointerEvents={searchOpen && collapsible ? "none" : "box-none"}
                style={{ opacity: searchOpen && collapsible ? 0 : 1 }}
              >
                {children}
              </View>
            ) : null}
            <FloatingSearchFab
              accessibilityLabel={accessibilityLabel || label}
              autoFocus={autoFocus}
              collapsible={collapsible}
              editable={editable && (!isOffline || localSearch)}
              focusRequest={searchFocusRequest}
              maxLength={maxLength}
              onChangeText={onChangeText}
              onFocusChange={setFocused}
              onOpenChange={setSearchOpen}
              placeholder={placeholder}
              testID={testID}
              trailing={
                children && layout === "inline" && !actionsAboveSearch
                  ? children
                  : undefined
              }
              trailingAction={searchTrailingAction}
              value={value}
            />
          </Animated.View>
        </Animated.View>
      ) : (
        <Animated.View
          pointerEvents={shouldHide ? "none" : "auto"}
          onLayout={onLayout}
          style={[
            // Owner rule (4 Nov 2026): a bottom action is a plain floating
            // button on the page, never wrapped in a sheet-like card bar.
            { backgroundColor: colors.background },
            slideStyle,
            fadeStyle,
          ]}
        >
          <View style={{ paddingBottom }}>
            <View
              className={
                variant === "action-bar"
                  ? "gap-3 px-4 pb-2 pt-3"
                  : "gap-3 px-4 pb-2 pt-2"
              }
            >
              <View
                className={
                  layout === "inline" ? "flex-row items-center gap-3" : "gap-3"
                }
              >
                {children}
              </View>
            </View>
          </View>
        </Animated.View>
      )}
    </FooterContainer>
  )
}
