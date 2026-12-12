import { Text } from "@/components/ui/text"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { View } from "react-native"
import type { HeroCardProps } from "../green-till/hero-card"
import { StatusPill } from "../green-till/kit"

type SummaryProps = Pick<
  HeroCardProps,
  "label" | "title" | "pill" | "amount" | "sub" | "stats" | "children"
>

/** One headline figure followed by full-width ledger lines. */
export function FinanceSummary({
  label,
  title,
  pill,
  amount,
  sub,
  stats,
  children,
}: SummaryProps) {
  const stacked = useLargeTextLayout()
  return (
    <View className="gap-2 border-b border-border py-4">
      {label || pill ? (
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          {label ? (
            <Text className="text-sm text-muted-foreground">{label}</Text>
          ) : null}
          {pill ? (
            <StatusPill
              label={pill.label}
              tone={
                pill.tone === "offline" || pill.tone === "draft"
                  ? "warn"
                  : "muted"
              }
            />
          ) : null}
        </View>
      ) : null}
      {title ? <Text variant="h3">{title}</Text> : null}
      {amount ? (
        <Text className="text-[36px] font-bold tracking-[-1.8px] tabular-nums text-foreground">
          {amount}
        </Text>
      ) : null}
      {sub ? (
        <Text className="text-sm text-muted-foreground">{sub}</Text>
      ) : null}
      {stats?.length ? (
        <View className="mt-2 border-t border-border pt-2">
          {stats.map(({ label, value, accent }) => (
            <View
              key={label}
              className={
                stacked
                  ? "gap-1 py-2"
                  : "flex-row flex-wrap items-baseline justify-between gap-2 py-2"
              }
            >
              <Text className="text-base">{label}</Text>
              <Text
                className={
                  accent
                    ? "text-base font-semibold tabular-nums text-tint-amber-foreground"
                    : "text-base font-semibold tabular-nums text-foreground"
                }
              >
                {value}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {children}
    </View>
  )
}
