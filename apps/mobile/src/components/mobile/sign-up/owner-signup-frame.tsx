import { BrandLogo } from "@/components/mobile/brand"
import { GreenTillSetupProgress } from "@/components/mobile/green-till/auth-screen"
import { LagoonStage } from "@/components/mobile/green-till/auth-stage"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { useColorScheme, useColors } from "@/hooks/use-color"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { GREEN_TILL_THEME } from "@/lib/green-till-theme"
import { nativeStackStatusBarStyle } from "@/lib/native-stack-status-bar"
import { Stack } from "expo-router"
import { StatusBar } from "expo-status-bar"
import {
  type ReactNode,
  createContext,
  useContext,
  useEffect,
  useRef,
} from "react"
import { BackHandler } from "react-native"
import { type ScrollView, View } from "react-native"
import { KeyboardAwareScrollView } from "react-native-keyboard-controller"
import { useSafeAreaInsets } from "react-native-safe-area-context"

const SectionScroll = createContext<(target: View) => void>(() => undefined)
export const useOwnerSectionScroll = () => useContext(SectionScroll)
export const useOwnerSignupColors = useColors

// Keep the custom scroll owner for section jumps, keyboard offsets and dragging.
export function OwnerSignupFrame({
  title,
  subtitle,
  progress,
  progressTotal,
  onBack,
  footer,
  footerHeight,
  collapsed,
  scrollEnabled,
  testID,
  children,
}: {
  title: string
  subtitle: string
  progress: number
  progressTotal: number
  onBack?: () => void
  footer: ReactNode
  footerHeight: number
  collapsed?: boolean
  scrollEnabled: boolean
  testID: string
  children: ReactNode
}) {
  const colors = useOwnerSignupColors()
  const { colorScheme } = useColorScheme()
  const palette = GREEN_TILL_THEME[colorScheme]
  const insets = useSafeAreaInsets()
  const scroll = useRef<ScrollView>(null)
  const offset = useRef(0)
  const largeText = useLargeTextLayout()
  const dark = colorScheme === "dark"
  const tone = dark ? "light" : "dark"
  // Android Back goes to the previous step, like the on-screen arrow, instead
  // of closing the app. An open sheet registers later, so it still closes first.
  const back = useRef(onBack)
  back.current = onBack
  const hasBack = Boolean(onBack)
  useEffect(() => {
    if (!hasBack) return
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        back.current?.()
        return true
      },
    )
    return () => subscription.remove()
  }, [hasBack])
  function jump(target: View) {
    target.measureInWindow((_x, y) =>
      scroll.current?.scrollTo({
        y: Math.max(0, offset.current + y - insets.top - 16),
        animated: true,
      }),
    )
  }
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: palette.stageCenter,
        paddingTop: insets.top,
      }}
      testID={testID}
    >
      <Stack.Screen options={nativeStackStatusBarStyle(tone)} />
      <StatusBar style={tone} />
      <SectionScroll.Provider value={jump}>
        <KeyboardAwareScrollView
          ref={scroll}
          scrollEnabled={scrollEnabled}
          bottomOffset={footerHeight + 12}
          extraKeyboardSpace={0}
          disableScrollOnKeyboardHide
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          onScroll={(event) => {
            offset.current = event.nativeEvent.contentOffset.y
          }}
          scrollEventThrottle={16}
          contentContainerStyle={{
            flexGrow: 1,
            backgroundColor: colors.background,
          }}
        >
          <View
            style={{
              height: collapsed ? 92 : largeText ? 120 : 266,
              backgroundColor: palette.stageCenter,
              overflow: "hidden",
            }}
          >
            {!collapsed && !largeText ? <LagoonStage /> : null}
            <View className="absolute left-5 right-4 top-3 min-h-12 flex-row items-center justify-between">
              <BrandLogo reverse={dark} width={92} />
              {onBack ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Previous step"
                  onPress={onBack}
                  haptic
                  className="size-12 items-center justify-center rounded-full active:bg-accent"
                >
                  <Icon name="ArrowLeft" size={22} color={colors.foreground} />
                </Pressable>
              ) : null}
            </View>
          </View>
          <View
            className="flex-1 -mt-[30px] rounded-t-[28px] bg-background px-[22px] pt-7"
            style={{ paddingBottom: Math.max(24, insets.bottom) }}
          >
            <View className="mb-4 gap-4">
              {!collapsed ? (
                <View className="gap-1">
                  <Text
                    accessibilityRole="header"
                    className="text-[30px] font-bold [-rn-line-height:36]"
                  >
                    {title}
                  </Text>
                  <Text className="text-base [-rn-line-height:22] text-muted-foreground">
                    {subtitle}
                  </Text>
                </View>
              ) : null}
              <GreenTillSetupProgress step={progress} total={progressTotal} />
            </View>
            {children}
          </View>
        </KeyboardAwareScrollView>
      </SectionScroll.Provider>
      {footer}
    </View>
  )
}
