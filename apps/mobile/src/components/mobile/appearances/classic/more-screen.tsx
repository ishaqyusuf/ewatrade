import {
  type MoreFrameProps,
  type MoreHeaderProps,
  businessInitials,
} from "@/components/mobile/more/more-presentation"
import { StatusBadge } from "@/components/mobile/status-badge"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColorScheme } from "@/hooks/use-color"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { useScrollEdgeFeedback } from "@/hooks/use-scroll-edge-feedback"
import type { AdminMoreItem } from "@/lib/admin-navigation"
import { withFloatingScroll } from "@/lib/floating-scroll-fade"
import { StatusBar } from "expo-status-bar"
import { VariableContextProvider } from "nativewind"
import type { ReactNode } from "react"
import { ScrollView } from "react-native-css/components/ScrollView"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { SectionHeader } from "../../green-till/kit"
import { useHomeGutter } from "./lagoon-home-art"

export function ClassicMoreFrame({ children, onScroll }: MoreFrameProps) {
  const gutter = useHomeGutter()
  const edgeFeedback = useScrollEdgeFeedback()
  const insets = useSafeAreaInsets()
  const { colorScheme } = useColorScheme()
  return (
    <VariableContextProvider
      value={{
        "--more-safe-top": insets.top,
        "--more-list-top": insets.top + 20,
        "--more-list-bottom": Math.max(insets.bottom + 116, 152),
      }}
    >
      <View className="flex-1 bg-background">
        <StatusBar animated style={colorScheme === "dark" ? "light" : "dark"} />
        <View
          pointerEvents="none"
          className="absolute inset-x-0 top-0 z-[100] h-[var(--more-safe-top)] bg-background"
        />
        <ScrollView
          {...edgeFeedback}
          className="flex-1"
          contentContainerClassName="gap-3 pt-[var(--more-list-top)] pb-[var(--more-list-bottom)]"
          contentContainerStyle={{ paddingHorizontal: gutter }}
          onScroll={withFloatingScroll(onScroll)}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      </View>
    </VariableContextProvider>
  )
}
export function ClassicMoreSection({
  title,
  children,
}: { title: string; children: ReactNode }) {
  return (
    <View>
      <SectionHeader title={title} />
      {children}
    </View>
  )
}
export function ClassicMoreHeader({
  onSyncPress,
  syncAlertCount,
  onLayout,
}: MoreHeaderProps) {
  const largeTextLayout = useLargeTextLayout()

  return (
    <View
      onLayout={onLayout}
      className={
        largeTextLayout
          ? "items-start gap-3"
          : "flex-row items-center justify-between gap-4"
      }
    >
      <View className={largeTextLayout ? "min-w-0" : "min-w-0 flex-1"}>
        <Text
          accessibilityRole="header"
          className="text-[30px] leading-9 font-bold tracking-tight text-foreground"
        >
          More
        </Text>
      </View>
      <Pressable
        accessibilityLabel={
          syncAlertCount > 0
            ? `Open sync status, ${syncAlertCount} items need attention`
            : "Open sync status"
        }
        accessibilityRole="button"
        className="relative min-h-12 flex-row items-center gap-2 active:bg-accent will-change-pressable"
        haptic
        onPress={onSyncPress}
      >
        <Icon className="size-[20px] text-primary" name="RefreshCw" />
        <Text className="text-sm font-extrabold text-primary">
          {syncAlertCount > 0 ? `Sync ${syncAlertCount}` : "Sync"}
        </Text>
        {syncAlertCount > 0 ? (
          <View className="absolute left-7 top-1 size-2.5 rounded-full border border-card bg-destructive" />
        ) : null}
      </Pressable>
    </View>
  )
}

export function ClassicMoreWorkspace({
  businessName,
  onPress,
  roleLabel,
}: {
  businessName: string
  onPress: () => void
  roleLabel: string
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Switch business, ${businessName}, ${roleLabel}`}
      haptic
      onPress={onPress}
      className="min-h-[72px] flex-row items-center gap-3 border-b border-border py-3"
    >
      <View className="size-[45px] items-center justify-center rounded-full bg-accent">
        <Text className="font-bold text-primary" maxFontSizeMultiplier={1.2}>
          {businessInitials(businessName)}
        </Text>
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-lg font-bold tracking-tight">{businessName}</Text>
        <Text className="text-sm text-muted-foreground">{roleLabel}</Text>
      </View>
      <Icon className="size-5 text-muted-foreground" name="ChevronRight" />
    </Pressable>
  )
}

export function ClassicMoreRow({
  detail,
  item,
  onPress,
}: {
  detail?: string
  item: AdminMoreItem
  onPress: () => void
}) {
  const danger = item.id === "sign-out"
  const large = useLargeTextLayout()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!item.disabled }}
      disabled={item.disabled}
      haptic
      onPress={item.disabled ? undefined : onPress}
      className="min-h-[56px] flex-row items-center gap-3 border-b border-border py-3 active:opacity-70"
    >
      <Icon
        name={item.icon}
        className={
          danger ? "size-[22px] text-destructive" : "size-[22px] text-primary"
        }
      />
      <View className="flex-1 gap-1">
        <Text
          className={
            danger
              ? "text-base font-medium text-destructive"
              : "text-base font-medium"
          }
        >
          {item.label}
        </Text>
        {detail ? (
          <Text className="text-sm text-muted-foreground">{detail}</Text>
        ) : null}
        {item.disabled && large ? (
          <StatusBadge label="Set up" tone="warning" />
        ) : null}
      </View>
      {item.disabled ? (
        large ? null : (
          <StatusBadge label="Set up" tone="warning" />
        )
      ) : danger ? null : (
        <Icon className="size-4 text-muted-foreground" name="ChevronRight" />
      )}
    </Pressable>
  )
}
