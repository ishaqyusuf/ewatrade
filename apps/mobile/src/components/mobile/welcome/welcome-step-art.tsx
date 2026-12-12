import { Icon } from "@/components/ui/icon"
import { LAGOON } from "@/lib/brand-theme"
import { hexToRgba } from "@ewatrade/utils/colors"
import {
  type ReactNode,
  createContext,
  useContext,
  useEffect,
  useState,
} from "react"
import { Text, type TextStyle, View } from "react-native"
import Animated, {
  Easing,
  FadeIn,
  FadeInRight,
  FadeInUp,
  ZoomIn,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated"
import Svg, { Path } from "react-native-svg"
import {
  type WelcomeStepKey,
  formatNaira,
  sampleQrPath,
} from "./welcome-steps-model"

/** The art is drawn on a 360-tall box and scaled to fit the screen. */
export const WELCOME_ART_HEIGHT = 360

export type WelcomeArtColors = {
  /** Field tint (background) and its ink. */
  tint: string
  ink: string
  /** App background (chat reply bubble). */
  background: string
  foreground: string
  gold: string
  waBubble: string
  waInk: string
  /** Product dots on the store step (the amber/sky/rose inks). */
  swatches: { amber: string; sky: string; rose: string }
}

type ArtProps = {
  colors: WelcomeArtColors
  reduced: boolean
  /** +1 forward, -1 back: entrance slides from that side. */
  direction: 1 | -1
}

const ease = Easing.bezier(0.2, 0.8, 0.2, 1)
// Art is an illustration with fixed geometry: cap text scaling inside it.
const ART_FONT_CAP = 1.15

/**
 * Reduce Motion: the final state at once. `ReduceMotion.System` alone still
 * waits out each entering delay, so staged items would pop in late.
 */
const ReducedArt = createContext(false)

function useEntering() {
  const reduced = useContext(ReducedArt)
  return {
    slideIn(direction: 1 | -1, delay: number) {
      if (reduced) return undefined
      const base = direction === 1 ? FadeInRight : FadeIn
      return base.delay(delay).duration(420).easing(ease)
    },
    popIn(delay: number) {
      if (reduced) return undefined
      return ZoomIn.delay(delay)
        .duration(420)
        .easing(Easing.out(Easing.back(1.6)))
    },
    riseIn(delay: number) {
      if (reduced) return undefined
      return FadeInUp.delay(delay).duration(550).easing(ease)
    },
  }
}

function ArtText({
  children,
  style,
}: {
  children: ReactNode
  style: TextStyle | TextStyle[]
}) {
  return (
    <Text maxFontSizeMultiplier={ART_FONT_CAP} numberOfLines={1} style={style}>
      {children}
    </Text>
  )
}

export function WelcomeStepArt({
  step,
  ...props
}: ArtProps & { step: WelcomeStepKey }) {
  return (
    <ReducedArt.Provider value={props.reduced}>
      <StepArt step={step} {...props} />
    </ReducedArt.Provider>
  )
}

function StepArt({ step, ...props }: ArtProps & { step: WelcomeStepKey }) {
  if (step === "run") return <RunArt {...props} />
  if (step === "store") return <StoreArt {...props} />
  if (step === "assist") return <AssistArt {...props} />
  return <ShopArt {...props} />
}

function rule(ink: string) {
  return hexToRgba(ink, 0.22)
}
function label(ink: string): TextStyle {
  return {
    color: ink,
    opacity: 0.78,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "800",
    letterSpacing: 0.96,
    textTransform: "uppercase",
  }
}

/* ---------- 1 · Run your business: counting sales, bars, ruled stats ---------- */

const BARS = [36, 52, 30, 64, 46, 72, 100]
const DAYS = ["M", "T", "W", "T", "F", "S", "Today"]

function RunArt({ colors, reduced, direction }: ArtProps) {
  const enter = useEntering()
  const ink = colors.ink
  return (
    <View style={{ flex: 1, paddingHorizontal: 24, paddingTop: 18 }}>
      <Animated.View entering={enter.slideIn(direction, 0)}>
        <ArtText style={label(ink)}>Example · Today’s sales</ArtText>
      </Animated.View>
      <Animated.View entering={enter.slideIn(direction, 60)}>
        <CountUp
          reduced={reduced}
          to={184500}
          style={{
            color: ink,
            fontSize: 52,
            lineHeight: 58,
            fontWeight: "800",
            letterSpacing: -2.3,
            marginTop: 4,
            fontVariant: ["tabular-nums"],
          }}
        />
      </Animated.View>
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-end",
          gap: 8,
          height: 128,
          marginTop: 18,
        }}
      >
        {BARS.map((height, index) => (
          <GrowBar
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed sample bars
            key={index}
            color={index === 6 ? ink : hexToRgba(ink, 0.26)}
            delay={280 + index * 55}
            height={height}
            reduced={reduced}
          />
        ))}
      </View>
      <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
        {DAYS.map((day, index) => (
          <Text
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed day labels
            key={index}
            maxFontSizeMultiplier={ART_FONT_CAP}
            numberOfLines={1}
            style={{
              flex: 1,
              textAlign: "center",
              color: ink,
              opacity: 0.72,
              fontSize: 11,
              fontWeight: "700",
            }}
          >
            {day}
          </Text>
        ))}
      </View>
      <View
        style={{
          flexDirection: "row",
          marginTop: 22,
          paddingTop: 14,
          borderTopWidth: 1,
          borderTopColor: rule(ink),
        }}
      >
        {[
          ["14", "orders"],
          ["40", "crates in stock"],
          ["₦22,000", "3 unpaid"],
        ].map(([value, caption], index) => (
          <Animated.View
            key={caption}
            entering={enter.slideIn(direction, 700 + index * 80)}
            style={{
              flex: 1,
              minWidth: 0,
              ...(index > 0
                ? {
                    marginLeft: 14,
                    paddingLeft: 14,
                    borderLeftWidth: 1,
                    borderLeftColor: rule(ink),
                  }
                : null),
            }}
          >
            <ArtText
              style={{
                color: ink,
                fontSize: 19,
                lineHeight: 24,
                fontWeight: "800",
                fontVariant: ["tabular-nums"],
              }}
            >
              {value}
            </ArtText>
            <ArtText
              style={{
                color: ink,
                opacity: 0.78,
                fontSize: 12,
                lineHeight: 16,
                fontWeight: "600",
              }}
            >
              {caption}
            </ArtText>
          </Animated.View>
        ))}
      </View>
    </View>
  )
}

function CountUp({
  to,
  reduced,
  style,
}: { to: number; reduced: boolean; style: TextStyle }) {
  const [value, setValue] = useState(reduced ? to : 0)
  useEffect(() => {
    if (reduced) {
      setValue(to)
      return
    }
    let frame = 0
    const start = Date.now()
    const tick = () => {
      const k = Math.min(1, (Date.now() - start) / 900)
      setValue(to * (1 - (1 - k) ** 3))
      if (k < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [reduced, to])
  return (
    <Text
      accessibilityLabel={formatNaira(to)}
      maxFontSizeMultiplier={ART_FONT_CAP}
      numberOfLines={1}
      style={style}
    >
      {formatNaira(value)}
    </Text>
  )
}

function GrowBar({
  height,
  color,
  delay,
  reduced,
}: { height: number; color: string; delay: number; reduced: boolean }) {
  const grow = useSharedValue(reduced ? 1 : 0)
  useEffect(() => {
    if (reduced) {
      grow.value = 1
      return
    }
    grow.value = withDelay(
      delay,
      withTiming(1, { duration: 600, easing: ease }),
    )
    return () => cancelAnimation(grow)
  }, [delay, grow, reduced])
  const style = useAnimatedStyle(() => ({
    transform: [{ scaleY: grow.value }],
  }))
  return (
    <Animated.View
      style={[
        {
          flex: 1,
          height: `${height}%`,
          backgroundColor: color,
          borderTopLeftRadius: 4,
          borderTopRightRadius: 4,
          transformOrigin: "bottom",
        },
        style,
      ]}
    />
  )
}

/* ---------- 2 · Online store: typed link, ruled product rows, new-order band ---------- */

const STORE_NAME = "nkechistores"
const PRODUCTS = [
  { name: "Eggs (crate)", price: "₦4,500", swatch: "amber" },
  { name: "Rice 50kg", price: "₦78,000", swatch: "sky" },
  { name: "Palm oil 5L", price: "₦9,800", swatch: "rose" },
] as const

function StoreArt({ colors, reduced, direction }: ArtProps) {
  const enter = useEntering()
  const ink = colors.ink
  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 24, paddingTop: 18 }}>
        <Animated.View entering={enter.slideIn(direction, 0)}>
          <ArtText style={label(ink)}>Your store link</ArtText>
        </Animated.View>
        <Animated.View
          entering={enter.slideIn(direction, 40)}
          style={{ flexDirection: "row", alignItems: "center", marginTop: 8 }}
        >
          <Icon
            name="Link"
            color={ink}
            size={20}
            strokeWidth={2.4}
            style={{ marginRight: 8 }}
          />
          <TypedLink ink={ink} reduced={reduced} />
        </Animated.View>
        <View
          style={{
            marginTop: 20,
            borderTopWidth: 1,
            borderTopColor: rule(ink),
          }}
        >
          {PRODUCTS.map((product, index) => (
            <Animated.View
              key={product.name}
              entering={enter.slideIn(direction, 520 + index * 90)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                minHeight: 52,
                borderBottomWidth: 1,
                borderBottomColor: rule(ink),
              }}
            >
              <View
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: 6,
                  backgroundColor: colors.swatches[product.swatch],
                }}
              />
              <ArtText
                style={{
                  flex: 1,
                  color: ink,
                  fontSize: 15,
                  fontWeight: "700",
                }}
              >
                {product.name}
              </ArtText>
              <ArtText
                style={{
                  color: ink,
                  fontSize: 15,
                  fontWeight: "800",
                  fontVariant: ["tabular-nums"],
                }}
              >
                {product.price}
              </ArtText>
            </Animated.View>
          ))}
        </View>
      </View>
      <Animated.View
        entering={enter.riseIn(1500)}
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          minHeight: 64,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          paddingHorizontal: 24,
          backgroundColor: ink,
        }}
      >
        <Icon name="Bell" color={colors.tint} size={22} strokeWidth={2.2} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <ArtText
            style={{
              color: colors.tint,
              fontSize: 15,
              lineHeight: 20,
              fontWeight: "800",
            }}
          >
            New order · Bisi A.
          </ArtText>
          <ArtText
            style={{
              color: colors.tint,
              opacity: 0.82,
              fontSize: 12.5,
              fontWeight: "600",
            }}
          >
            Example · 3 items
          </ArtText>
        </View>
        <ArtText
          style={{
            color: colors.tint,
            fontSize: 17,
            fontWeight: "800",
            fontVariant: ["tabular-nums"],
          }}
        >
          ₦13,300
        </ArtText>
      </Animated.View>
    </View>
  )
}

function TypedLink({ ink, reduced }: { ink: string; reduced: boolean }) {
  const [typed, setTyped] = useState(reduced ? STORE_NAME.length : 0)
  useEffect(() => {
    if (reduced) {
      setTyped(STORE_NAME.length)
      return
    }
    let interval: ReturnType<typeof setInterval> | undefined
    const start = setTimeout(() => {
      interval = setInterval(() => {
        setTyped((count) => {
          if (count + 1 >= STORE_NAME.length && interval)
            clearInterval(interval)
          return Math.min(STORE_NAME.length, count + 1)
        })
      }, 75)
    }, 320)
    return () => {
      clearTimeout(start)
      if (interval) clearInterval(interval)
    }
  }, [reduced])
  const text: TextStyle = {
    color: ink,
    fontSize: 21,
    lineHeight: 30,
    fontWeight: "800",
    letterSpacing: -0.4,
  }
  return (
    <View
      accessibilityLabel={`${STORE_NAME}.ewatrade.com`}
      style={{ flexDirection: "row", alignItems: "center", flexShrink: 1 }}
    >
      <ArtText style={text}>{STORE_NAME.slice(0, typed)}</ArtText>
      <ArtText style={[text, { opacity: 0.6 }]}>.ewatrade.com</ArtText>
      {reduced ? null : <Caret color={ink} />}
    </View>
  )
}

function Caret({ color }: { color: string }) {
  const opacity = useSharedValue(1)
  useEffect(() => {
    opacity.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 400 }),
        withTiming(0, { duration: 0 }),
        withTiming(0, { duration: 400 }),
        withTiming(1, { duration: 0 }),
      ),
      -1,
    )
    return () => cancelAnimation(opacity)
  }, [opacity])
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }))
  return (
    <Animated.View
      style={[
        { width: 2, height: 22, marginLeft: 1, backgroundColor: color },
        style,
      ]}
    />
  )
}

/* ---------- 3 · WhatsApp assistant: the chat on the field, then Sale recorded ---------- */

function AssistArt({ colors, reduced, direction }: ArtProps) {
  const enter = useEntering()
  const ink = colors.ink
  const [typing, setTyping] = useState(false)
  useEffect(() => {
    if (reduced) return
    const show = setTimeout(() => setTyping(true), 850)
    const hide = setTimeout(() => setTyping(false), 1900)
    return () => {
      clearTimeout(show)
      clearTimeout(hide)
    }
  }, [reduced])
  return (
    <View style={{ flex: 1, paddingHorizontal: 24, paddingTop: 18 }}>
      <Animated.View
        entering={enter.slideIn(direction, 0)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          paddingBottom: 14,
          borderBottomWidth: 1,
          borderBottomColor: rule(ink),
        }}
      >
        <View
          style={{
            width: 34,
            height: 34,
            borderRadius: 17,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: LAGOON.fixed.whatsapp,
          }}
        >
          <Icon
            name="WhatsApp"
            color={LAGOON.light.paper}
            size={19}
            strokeWidth={2}
          />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <ArtText
            style={{
              color: ink,
              fontSize: 15,
              lineHeight: 19,
              fontWeight: "800",
            }}
          >
            ẸwáTrade assistant
          </ArtText>
          <ArtText
            style={{
              color: ink,
              opacity: 0.78,
              fontSize: 12,
              fontWeight: "600",
            }}
          >
            on WhatsApp
          </ArtText>
        </View>
      </Animated.View>
      <View style={{ marginTop: 16, minHeight: 196, gap: 8 }}>
        <Bubble colors={colors} delay={350} from="user" time="9:41">
          How much did we sell today?
        </Bubble>
        {typing ? <TypingDots colors={colors} /> : null}
        <Bubble colors={colors} delay={1900} from="assistant" time="9:41">
          Example: <Text style={{ fontWeight: "800" }}>₦184,500</Text> from 14
          orders. 3 customers still owe ₦22,000.
        </Bubble>
        <Bubble colors={colors} delay={2700} from="user" time="9:42">
          Record 2 crates of eggs for Bisi, paid
        </Bubble>
      </View>
      <Animated.View
        entering={enter.popIn(3300)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          marginTop: 4,
        }}
      >
        <View
          style={{
            width: 26,
            height: 26,
            borderRadius: 13,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: ink,
          }}
        >
          <Icon name="Check" color={colors.tint} size={15} strokeWidth={3} />
        </View>
        <ArtText style={{ color: ink, fontSize: 15, fontWeight: "800" }}>
          Sale recorded{" "}
          <Text style={{ fontSize: 13, fontWeight: "600", opacity: 0.78 }}>
            · ₦9,000
          </Text>
        </ArtText>
      </Animated.View>
    </View>
  )
}

function Bubble({
  children,
  colors,
  delay,
  from,
  time,
}: {
  children: ReactNode
  colors: WelcomeArtColors
  delay: number
  from: "user" | "assistant"
  time: string
}) {
  const enter = useEntering()
  const user = from === "user"
  const ink = user ? colors.waInk : colors.foreground
  return (
    <Animated.View
      entering={enter.popIn(delay)}
      style={{
        alignSelf: user ? "flex-end" : "flex-start",
        maxWidth: "86%",
        paddingHorizontal: 12,
        paddingVertical: 9,
        borderRadius: 14,
        borderBottomRightRadius: user ? 4 : 14,
        borderBottomLeftRadius: user ? 14 : 4,
        backgroundColor: user ? colors.waBubble : colors.background,
      }}
    >
      <Text
        maxFontSizeMultiplier={ART_FONT_CAP}
        style={{ color: ink, fontSize: 14, lineHeight: 19 }}
      >
        {children}
      </Text>
      <Text
        maxFontSizeMultiplier={ART_FONT_CAP}
        style={{
          color: ink,
          opacity: 0.55,
          fontSize: 10,
          textAlign: "right",
          marginTop: 2,
        }}
      >
        {time}
      </Text>
    </Animated.View>
  )
}

function TypingDots({ colors }: { colors: WelcomeArtColors }) {
  const enter = useEntering()
  return (
    <Animated.View
      entering={enter.popIn(0)}
      style={{
        alignSelf: "flex-start",
        flexDirection: "row",
        gap: 4,
        paddingHorizontal: 12,
        paddingVertical: 11,
        borderRadius: 14,
        borderBottomLeftRadius: 4,
        backgroundColor: colors.background,
      }}
    >
      {[0, 150, 300].map((delay) => (
        <Dot key={delay} color={colors.foreground} delay={delay} />
      ))}
    </Animated.View>
  )
}

function Dot({ color, delay }: { color: string; delay: number }) {
  const lift = useSharedValue(0)
  useEffect(() => {
    lift.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(1, { duration: 450 }),
          withTiming(0, { duration: 450 }),
        ),
        -1,
      ),
    )
    return () => cancelAnimation(lift)
  }, [delay, lift])
  const style = useAnimatedStyle(() => ({
    opacity: 0.5 + lift.value * 0.5,
    transform: [{ translateY: -3 * lift.value }],
  }))
  return (
    <Animated.View
      style={[
        { width: 6, height: 6, borderRadius: 3, backgroundColor: color },
        style,
      ]}
    />
  )
}

/* ---------- 4 · Shop by scanning: the code in ink, scan line, ruled shop rows ---------- */

const QR_SIZE = 148
const QR_PATH = sampleQrPath("freshmart-lekki")

function ShopArt({ colors, reduced, direction }: ArtProps) {
  const enter = useEntering()
  const ink = colors.ink
  return (
    <View style={{ flex: 1, paddingHorizontal: 24, paddingTop: 18 }}>
      <Animated.View entering={enter.slideIn(direction, 0)}>
        <ArtText style={label(ink)}>Shop code</ArtText>
      </Animated.View>
      <Animated.View
        entering={enter.slideIn(direction, 60)}
        style={{
          width: QR_SIZE,
          height: QR_SIZE,
          marginTop: 20,
          marginLeft: 14,
        }}
      >
        <Svg width={QR_SIZE} height={QR_SIZE} viewBox="-1 -1 27 27">
          <Path d={QR_PATH} fill={ink} fillRule="evenodd" />
        </Svg>
        {reduced ? null : <ScanLine color={colors.gold} />}
        <Corners color={colors.gold} />
      </Animated.View>
      <View
        style={{
          position: "absolute",
          left: 24,
          right: 24,
          bottom: 4,
          borderTopWidth: 1,
          borderTopColor: rule(ink),
        }}
      >
        <Animated.View
          entering={enter.popIn(1500)}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            minHeight: 60,
          }}
        >
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 11,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: LAGOON.fixed.whatsappDark,
            }}
          >
            <Text
              maxFontSizeMultiplier={ART_FONT_CAP}
              style={{
                color: LAGOON.light.paper,
                fontSize: 13,
                fontWeight: "900",
              }}
            >
              FL
            </Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <ArtText
              style={{
                color: ink,
                fontSize: 15,
                lineHeight: 20,
                fontWeight: "800",
              }}
            >
              Freshmart Lekki
            </ArtText>
            <ArtText
              style={{
                color: ink,
                opacity: 0.78,
                fontSize: 12.5,
                fontWeight: "600",
              }}
            >
              Open now · Lekki Phase 1
            </ArtText>
          </View>
          <View
            style={{
              width: 28,
              height: 28,
              borderRadius: 14,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: ink,
            }}
          >
            <Icon name="Check" color={colors.tint} size={16} strokeWidth={3} />
          </View>
        </Animated.View>
        <Animated.View
          entering={enter.popIn(2000)}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            minHeight: 60,
            borderTopWidth: 1,
            borderTopColor: rule(ink),
          }}
        >
          <View style={{ width: 36, alignItems: "center" }}>
            <Icon name="ShoppingCart" color={ink} size={24} strokeWidth={2} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <ArtText
              style={{
                color: ink,
                fontSize: 15,
                lineHeight: 20,
                fontWeight: "800",
              }}
            >
              3 items on your list
            </ArtText>
            <ArtText
              style={{
                color: ink,
                opacity: 0.78,
                fontSize: 12.5,
                fontWeight: "600",
              }}
            >
              Example · ₦12,450
            </ArtText>
          </View>
        </Animated.View>
      </View>
    </View>
  )
}

function ScanLine({ color }: { color: string }) {
  const travel = useSharedValue(0)
  useEffect(() => {
    travel.value = withRepeat(
      withTiming(1, {
        duration: 1800,
        easing: Easing.inOut(Easing.ease),
      }),
      -1,
      true,
    )
    return () => cancelAnimation(travel)
  }, [travel])
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: travel.value * (QR_SIZE - 3) }],
  }))
  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: -4,
          right: -4,
          top: 0,
          height: 3,
          borderRadius: 2,
          backgroundColor: color,
          shadowColor: color,
          shadowOpacity: 0.8,
          shadowRadius: 6,
          shadowOffset: { width: 0, height: 0 },
        },
        style,
      ]}
    />
  )
}

function Corners({ color }: { color: string }) {
  // One SVG path: RN partial borders with a radius leave pale stubs.
  const size = QR_SIZE + 28
  const arm = 22
  const c = 1.75 // half the stroke: keeps the outer edge on the box
  const rc = 8.25 // 10pt outer radius
  const e = size - c
  const d = [
    `M${c} ${arm}V${c + rc}a${rc} ${rc} 0 0 1 ${rc} ${-rc}H${arm}`,
    `M${size - arm} ${c}H${e - rc}a${rc} ${rc} 0 0 1 ${rc} ${rc}V${arm}`,
    `M${c} ${size - arm}V${e - rc}a${rc} ${rc} 0 0 0 ${rc} ${rc}H${arm}`,
    `M${size - arm} ${e}H${e - rc}a${rc} ${rc} 0 0 0 ${rc} ${-rc}V${size - arm}`,
  ].join("")
  return (
    <Svg
      height={size}
      pointerEvents="none"
      style={{ position: "absolute", top: -14, left: -14 }}
      viewBox={`0 0 ${size} ${size}`}
      width={size}
    >
      <Path d={d} fill="none" stroke={color} strokeWidth={3.5} />
    </Svg>
  )
}
