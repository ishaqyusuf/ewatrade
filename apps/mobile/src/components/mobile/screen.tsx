import { useColors } from "@/hooks/use-color"
import { useScrollEdgeFeedback } from "@/hooks/use-scroll-edge-feedback"
import { withFloatingScroll } from "@/lib/floating-scroll-fade"
import { cn } from "@/lib/utils"
import type { ReactElement, ReactNode } from "react"
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type RefreshControlProps,
  type StyleProp,
  View,
  type ViewStyle,
  useWindowDimensions,
} from "react-native"
import { KeyboardAwareScrollView } from "react-native-keyboard-controller"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { SearchFooterScope, SearchFooterSpacer } from "./search-footer-scope"

type MobileScreenProps = {
  backgroundColor?: string
  children: ReactNode
  contentClassName?: string
  contentContainerStyle?: StyleProp<ViewStyle>
  keyboardAutoScrollEnabled?: boolean
  keyboardBottomOffset?: number
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void
  refreshControl?: ReactElement<RefreshControlProps>
  safeAreaColor?: string
  scrollEnabled?: boolean
  scroll?: boolean
  testID?: string
}

export function MobileScreen({
  backgroundColor,
  children,
  contentClassName,
  contentContainerStyle,
  keyboardAutoScrollEnabled = true,
  keyboardBottomOffset = 88,
  onScroll,
  refreshControl,
  safeAreaColor,
  scroll = true,
  scrollEnabled = true,
  testID,
}: MobileScreenProps) {
  const edgeFeedback = useScrollEdgeFeedback()
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const gutter = width < 360 ? "px-4" : width >= 700 ? "px-14" : "px-[22px]"
  const bottomPadding = Math.max(insets.bottom + 24, 40)

  return (
    <View
      style={{
        backgroundColor: safeAreaColor ?? backgroundColor ?? colors.background,
        flex: 1,
        paddingTop: insets.top,
      }}
      testID={testID}
    >
      <View
        style={{
          backgroundColor: backgroundColor ?? colors.background,
          flex: 1,
        }}
      >
        <SearchFooterScope>
          {scroll ? (
            <KeyboardAwareScrollView
              {...edgeFeedback}
              scrollEnabled={scrollEnabled}
              className="flex-1"
              bottomOffset={keyboardBottomOffset}
              contentContainerStyle={[
                { flexGrow: 1, paddingBottom: bottomPadding },
                contentContainerStyle,
              ]}
              disableScrollOnKeyboardHide
              enabled={keyboardAutoScrollEnabled}
              keyboardDismissMode="interactive"
              keyboardShouldPersistTaps="handled"
              // Its search footer (SearchFooterScope) dims while this scrolls.
              onScroll={withFloatingScroll(onScroll)}
              refreshControl={refreshControl}
              scrollEventThrottle={16}
            >
              <View className={cn("min-h-full py-6", gutter, contentClassName)}>
                {children}
                <SearchFooterSpacer />
              </View>
            </KeyboardAwareScrollView>
          ) : (
            <View className={cn("flex-1 py-6", gutter, contentClassName)}>
              <View
                style={[
                  { flex: 1, paddingBottom: bottomPadding },
                  contentContainerStyle,
                ]}
              >
                {children}
              </View>
            </View>
          )}
        </SearchFooterScope>
      </View>
    </View>
  )
}
