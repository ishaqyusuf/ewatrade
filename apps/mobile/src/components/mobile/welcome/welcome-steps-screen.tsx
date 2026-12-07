import { ActionButton } from "@/components/mobile/action-button"
import { BrandMark } from "@/components/mobile/brand"
import { Pressable } from "@/components/ui/pressable"
import { useColorScheme, useColors } from "@/hooks/use-color"
import { markWelcomeStepsSeen } from "@/lib/first-launch"
import { GREEN_TILL_THEME } from "@/lib/green-till-theme"
import { useRouter } from "expo-router"
import { useCallback, useEffect, useMemo, useState } from "react"
import {
  BackHandler,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from "react-native"
import { Gesture, GestureDetector } from "react-native-gesture-handler"
import Animated, {
  Easing,
  FadeIn,
  FadeInLeft,
  FadeInRight,
  FadeOut,
  ReduceMotion,
  interpolateColor,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import {
  WELCOME_ART_HEIGHT,
  type WelcomeArtColors,
  WelcomeStepArt,
} from "./welcome-step-art"
import { WELCOME_STEPS, nextWelcomeStep } from "./welcome-steps-model"

const ease = Easing.bezier(0.2, 0.8, 0.2, 1)
const LAST = WELCOME_STEPS.length - 1
const STEP_INDEXES = WELCOME_STEPS.map((_, index) => index)

/**
 * First-launch welcome (Workshop `mobile/welcome-onboarding` 04 Flat): one
 * full-bleed colour field per step with the product moment on it, then big
 * type, an n / 4 counter with a progress line, and Next → Get started.
 * Shown once per install; Skip and Get started open the real login.
 */
export function WelcomeStepsScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const colors = useColors()
  const { colorScheme } = useColorScheme()
  const palette = GREEN_TILL_THEME[colorScheme]
  const reduced = useReducedMotion()
  const [index, setIndex] = useState(0)
  const [direction, setDirection] = useState<1 | -1>(1)
  const progress = useSharedValue(0)

  useEffect(() => {
    void markWelcomeStepsSeen().catch(() => undefined)
  }, [])

  const finish = useCallback(() => {
    router.replace("/login")
  }, [router])

  const go = useCallback(
    (delta: 1 | -1) => {
      const next = nextWelcomeStep(index, delta)
      if (next === "done") return finish()
      if (next === index) return
      setDirection(delta)
      setIndex(next)
    },
    [finish, index],
  )

  useEffect(() => {
    progress.value = reduced
      ? index
      : withTiming(index, { duration: 520, easing: ease })
  }, [index, progress, reduced])

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (index === 0) return false
      go(-1)
      return true
    })
    return () => sub.remove()
  }, [go, index])

  const tints = useMemo(
    () => WELCOME_STEPS.map((step) => palette[step.tint]),
    [palette],
  )
  const step = WELCOME_STEPS[index] ?? WELCOME_STEPS[0]
  const ink = palette[`${step.tint}Foreground`]
  const artColors: WelcomeArtColors = {
    tint: palette[step.tint],
    ink,
    background: colors.background,
    foreground: colors.foreground,
    gold: palette.gold,
    waBubble: colorScheme === "dark" ? "#144D37" : "#D9FDD3",
    waInk: colorScheme === "dark" ? "#E9EDEF" : "#111B21",
    swatches: {
      amber: palette.amberForeground,
      sky: palette.skyForeground,
      rose: palette.roseForeground,
    },
  }

  const fieldStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.value, STEP_INDEXES, tints),
  }))
  const lineStyle = useAnimatedStyle(() => ({
    width: `${((progress.value + 1) / WELCOME_STEPS.length) * 100}%`,
  }))

  // Small screens: the art keeps its 360pt drawing and scales down.
  const compact = window.height < 720
  const artHeight = Math.round(
    Math.min(
      WELCOME_ART_HEIGHT,
      Math.max(200, window.height * (compact ? 0.34 : 0.443)),
    ),
  )
  const artScale = artHeight / WELCOME_ART_HEIGHT
  const headerHeight = 44
  const fieldHeight = insets.top + headerHeight + artHeight

  const swipe = Gesture.Pan()
    .activeOffsetX([-24, 24])
    .failOffsetY([-16, 16])
    .onEnd((event) => {
      if (event.translationX < -48) runOnJS(go)(1)
      else if (event.translationX > 48) runOnJS(go)(-1)
    })

  const textEntering = (direction === 1 ? FadeInRight : FadeInLeft)
    .duration(420)
    .easing(ease)
    .reduceMotion(ReduceMotion.System)
  const leaving = FadeOut.duration(150).reduceMotion(ReduceMotion.System)
  const artEntering = FadeIn.duration(200).reduceMotion(ReduceMotion.System)

  return (
    <View
      style={{ flex: 1, backgroundColor: colors.background }}
      testID="welcome-steps"
    >
      <GestureDetector gesture={swipe}>
        <View style={{ height: fieldHeight }}>
          <Animated.View
            style={[
              {
                position: "absolute",
                left: 0,
                right: 0,
                top: 0,
                bottom: 0,
              },
              fieldStyle,
            ]}
          />
          <View
            style={{
              height: insets.top + headerHeight,
              paddingTop: insets.top,
              paddingLeft: 24,
              paddingRight: 10,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <View accessibilityLabel="ẸwáTrade" accessible>
              <BrandMark color={ink} size={26} />
            </View>
            {index < LAST ? (
              <Pressable
                accessibilityHint="Skips the introduction and opens sign in"
                accessibilityRole="button"
                hitSlop={8}
                noRipple
                onPress={finish}
                style={{
                  minHeight: 44,
                  paddingHorizontal: 14,
                  justifyContent: "center",
                }}
                testID="welcome-skip"
              >
                <Text
                  maxFontSizeMultiplier={1.4}
                  style={{ color: ink, fontSize: 16, fontWeight: "700" }}
                >
                  Skip
                </Text>
              </Pressable>
            ) : null}
          </View>
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ height: artHeight, overflow: "hidden" }}
          >
            <Animated.View
              key={step.key}
              entering={artEntering}
              exiting={leaving}
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: window.width / artScale,
                height: WELCOME_ART_HEIGHT,
                transform: [{ scale: artScale }],
                transformOrigin: "top left",
              }}
            >
              <WelcomeStepArt
                colors={artColors}
                direction={direction}
                reduced={reduced}
                step={step.key}
              />
            </Animated.View>
          </View>
        </View>
      </GestureDetector>

      <ScrollView
        bounces={false}
        contentContainerStyle={{
          paddingHorizontal: 24,
          paddingTop: compact ? 18 : 30,
          paddingBottom: 12,
        }}
        showsVerticalScrollIndicator={false}
        style={{ flex: 1 }}
      >
        <Animated.View key={step.key} entering={textEntering} exiting={leaving}>
          <Text
            accessibilityRole="header"
            style={{
              color: colors.foreground,
              fontSize: compact ? 24 : 30,
              lineHeight: compact ? 29 : 35,
              fontWeight: "800",
              letterSpacing: compact ? -0.6 : -1,
            }}
          >
            {step.title}
          </Text>
          <Text
            style={{
              color: colors.mutedForeground,
              fontSize: 16,
              lineHeight: 23,
              marginTop: compact ? 8 : 12,
            }}
          >
            {step.body}
          </Text>
        </Animated.View>
      </ScrollView>

      <View
        style={{
          paddingHorizontal: 24,
          paddingTop: 8,
          paddingBottom: Math.max(insets.bottom, 16) + (compact ? 6 : 10),
          gap: compact ? 12 : 18,
        }}
      >
        <View
          accessibilityLabel={`Step ${index + 1} of ${WELCOME_STEPS.length}`}
          accessible
          style={{ flexDirection: "row", alignItems: "center", gap: 14 }}
        >
          <Text
            maxFontSizeMultiplier={1.4}
            style={{
              color: colors.foreground,
              fontSize: 13,
              fontWeight: "800",
              minWidth: 34,
              fontVariant: ["tabular-nums"],
            }}
          >
            {index + 1} / {WELCOME_STEPS.length}
          </Text>
          <View
            style={{
              flex: 1,
              height: 3,
              borderRadius: 2,
              overflow: "hidden",
              backgroundColor: colors.border,
            }}
          >
            <Animated.View
              style={[
                {
                  height: 3,
                  borderRadius: 2,
                  backgroundColor: colors.primary,
                },
                lineStyle,
              ]}
            />
          </View>
        </View>
        <ActionButton
          accessibilityHint={
            index === LAST ? "Opens sign in" : "Shows the next step"
          }
          onPress={() => go(1)}
          testID="welcome-next"
          trailingIcon="ArrowRight"
        >
          {index === LAST ? "Get started" : "Next"}
        </ActionButton>
      </View>
    </View>
  )
}
