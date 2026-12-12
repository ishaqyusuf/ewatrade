import { ActionButton } from "@/components/mobile/action-button"
import type { HeroCardProps } from "@/components/mobile/green-till/hero-card"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { cn } from "@/lib/utils"

type Props = Pick<
  HeroCardProps,
  | "label"
  | "amount"
  | "title"
  | "pill"
  | "sub"
  | "meter"
  | "stats"
  | "children"
  | "cta"
>

export function OrderSummary({
  label,
  amount,
  title,
  pill,
  sub,
  meter,
  stats,
  children,
  cta,
}: Props) {
  return (
    <View className="gap-1.5 border-b border-border py-3">
      <View className="flex-row flex-wrap items-baseline justify-between gap-2">
        <Text className="text-sm text-muted-foreground">{label}</Text>
        {pill ? (
          <Text
            className={cn(
              "text-sm font-semibold",
              pill.tone === "offline" || pill.tone === "draft"
                ? "text-tint-amber-foreground"
                : "text-primary",
            )}
          >
            {pill.label}
          </Text>
        ) : null}
      </View>
      <Text
        accessibilityRole="header"
        className={cn(
          "font-bold tracking-tight text-foreground",
          amount ? "text-[34px] tabular-nums" : "text-2xl",
        )}
      >
        {amount ?? title}
      </Text>
      {sub ? (
        <Text className="text-sm text-muted-foreground">{sub}</Text>
      ) : null}
      {meter ? (
        <View className="flex-row items-center gap-3">
          <View className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
            <View
              className={cn(
                "h-full",
                meter.tone === "gold"
                  ? "bg-primary"
                  : "bg-tint-mint-foreground",
              )}
              style={{ width: `${meter.percent}%` }}
            />
          </View>
          <Text className="text-xs text-muted-foreground">{meter.label}</Text>
        </View>
      ) : null}
      {stats ? (
        <View className="mt-2 flex-row flex-wrap gap-3">
          {stats.map((stat) => (
            <View key={stat.label} className="min-w-20 grow gap-1">
              <Text className="text-xs text-muted-foreground">
                {stat.label}
              </Text>
              <Text
                className={cn(
                  "text-sm font-bold tabular-nums",
                  stat.accent
                    ? "text-tint-amber-foreground"
                    : "text-foreground",
                )}
              >
                {stat.value}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {children}
      {cta ? (
        <ActionButton icon={cta.icon} onPress={cta.onPress} testID={cta.testID}>
          {cta.label}
        </ActionButton>
      ) : null}
    </View>
  )
}
