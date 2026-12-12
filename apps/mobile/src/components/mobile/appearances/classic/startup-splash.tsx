import { ActionButton } from "@/components/mobile/action-button"
import { BrandMark, BrandWordmark } from "@/components/mobile/brand"
import { LagoonStage } from "@/components/mobile/green-till/auth-stage"
import { Text } from "@/components/ui/text"
import { useColorScheme, useColors } from "@/hooks/use-color"
import { GREEN_TILL_THEME } from "@/lib/green-till-theme"
import type { StartupSplashProps } from "@/lib/startup-splash-state"
import { StatusBar } from "expo-status-bar"
import { ActivityIndicator, ScrollView, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

export function ClassicStartupSplash(props: StartupSplashProps) {
  const { colorScheme } = useColorScheme()
  const colors = useColors()
  const dark = colorScheme === "dark"
  const insets = useSafeAreaInsets()
  const state = props.state ?? "normal"
  const failed = state === "error" || state === "offline"

  return (
    <View className="flex-1 bg-background" testID={`startup-splash-${state}`}>
      <StatusBar style={dark ? "light" : "dark"} />
      <ScrollView
        bounces={false}
        contentContainerStyle={{
          flexGrow: 1,
          paddingBottom: Math.max(insets.bottom, 16),
        }}
      >
        <View
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          style={{
            height: 266 + insets.top,
            backgroundColor: GREEN_TILL_THEME[colorScheme].stageCenter,
          }}
        >
          <LagoonStage />
        </View>
        <View className="-mt-[30px] flex-1 rounded-t-[28px] bg-background px-[22px] py-7">
          <View
            accessible
            accessibilityLabel={failed ? "ẸwáTrade" : "ẸwáTrade is opening"}
            accessibilityRole={failed ? "image" : "progressbar"}
            accessibilityState={{ busy: !failed }}
            className="min-h-[210px] flex-1 items-center justify-center gap-3"
          >
            <BrandMark color={colors.primary} size={64} />
            <BrandWordmark reverse={dark} width={145} />
            <Text className="text-center text-base text-muted-foreground">
              Come. Trade. Together.
            </Text>
          </View>
          {failed ? (
            <View className="gap-5 border-t border-border pt-5">
              <View accessibilityRole="alert" className="gap-1">
                <Text className="text-[21px] font-bold [-rn-line-height:26]">
                  {state === "offline"
                    ? "You’re offline"
                    : "We couldn’t check your access"}
                </Text>
                <Text className="text-base text-muted-foreground [-rn-line-height:22]">
                  {state === "offline"
                    ? "We’ll open your business once we can confirm your access."
                    : "You’re signed in. Check your connection and try again."}
                </Text>
              </View>
              <ActionButton
                icon="RefreshCw"
                onPress={props.onRetry}
                testID="startup-access-retry"
              >
                Try again
              </ActionButton>
            </View>
          ) : (
            <View className="h-12 justify-center">
              {state === "busy" ? (
                <ActivityIndicator color={colors.primary} />
              ) : null}
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  )
}
