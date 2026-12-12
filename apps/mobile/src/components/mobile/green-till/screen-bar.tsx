import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColors } from "@/hooks/use-color"
import type { ReactNode } from "react"

export function ScreenBar({
  kind = "close",
  label,
  onPress,
  title,
  trailing,
}: {
  kind?: "close" | "back"
  label: string
  onPress: () => void
  title: string
  trailing?: ReactNode
}) {
  const colors = useColors()
  return (
    <View className="min-h-[69px] flex-row items-center gap-2">
      <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        className="-ml-3 size-12 items-center justify-center rounded-full active:opacity-80"
        haptic
        onPress={onPress}
        transition
      >
        <Icon
          className="size-6"
          color={colors.foreground}
          name={kind === "back" ? "ChevronLeft" : "X"}
        />
      </Pressable>
      <Text
        accessibilityRole="header"
        className="min-w-0 flex-1 text-[21px] leading-[26px] font-bold tracking-tight text-foreground"
      >
        {title}
      </Text>
      {trailing}
    </View>
  )
}
