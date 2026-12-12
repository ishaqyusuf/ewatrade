import { Text } from "@/components/ui/text"
import { useColorScheme } from "@/hooks/use-color"
import { Image } from "expo-image"
import { StyleSheet, View } from "react-native"
import Animated, { FadeIn, ReduceMotion } from "react-native-reanimated"

/** Quiet sky for account details. The sheet overlaps only the water. */
export function LagoonStage({
  title,
  detail,
  focus = 0.5,
}: { title?: string; detail?: string; focus?: number }) {
  const { colorScheme } = useColorScheme()
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Image
        accessible={false}
        source={
          colorScheme === "dark"
            ? require("../../../../assets/images/lagoon-night.png")
            : require("../../../../assets/images/lagoon-day.png")
        }
        contentFit="cover"
        contentPosition={{ left: `${focus * 100}%`, bottom: 0 }}
        style={StyleSheet.absoluteFill}
      />
      {title ? (
        <View className="absolute left-[22px] right-[22px] top-[65px]">
          <Text
            className="text-xl font-bold tracking-tight text-foreground"
            numberOfLines={1}
          >
            {title}
          </Text>
          {detail ? (
            <Text className="mt-1 text-sm text-foreground" numberOfLines={1}>
              {detail}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

export function VerifyStage({
  email,
  channel = "email",
}: { email?: string; channel?: "email" | "whatsapp" }) {
  return (
    <LagoonStage
      title={channel === "whatsapp" ? "Check WhatsApp" : "Check your email"}
      detail={email || "We sent your code"}
    />
  )
}

export function SalesRepExampleStage() {
  return <LagoonStage focus={0.22} />
}

export function NoAccessStage() {
  return <LagoonStage focus={0.78} />
}

export function SetupPreviewStage({
  businessName,
  chips,
  ownerLine,
}: {
  businessName?: string
  chips: string[]
  ownerLine?: { title: string; subtitle: string }
}) {
  return (
    <LagoonStage
      title={businessName?.trim() || "Your business"}
      detail={[...chips, ownerLine?.title, ownerLine?.subtitle]
        .filter(Boolean)
        .join(" · ")}
    />
  )
}

export function IntroStage({ index }: { index: number; direction?: 1 | -1 }) {
  return (
    <Animated.View
      key={index}
      style={StyleSheet.absoluteFill}
      entering={FadeIn.duration(210).reduceMotion(ReduceMotion.System)}
    >
      <LagoonStage focus={[0, 0.5, 1][index]} />
    </Animated.View>
  )
}
