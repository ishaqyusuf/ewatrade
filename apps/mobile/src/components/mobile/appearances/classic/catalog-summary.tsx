import { ActionButton } from "@/components/mobile/action-button"
import type { HeroCardProps } from "@/components/mobile/green-till/hero-card"
import { StatusPill } from "@/components/mobile/green-till/kit"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"

type SummaryProps = Pick<
  HeroCardProps,
  | "amount"
  | "amountContent"
  | "children"
  | "cta"
  | "label"
  | "pill"
  | "stats"
  | "testID"
  | "title"
  | "top"
> & { sub?: string }

/** Inline summary for catalog, customer and work records. */
export function RecordSummary({
  amount,
  amountContent,
  children,
  cta,
  label,
  pill,
  stats,
  sub,
  testID,
  title,
  top,
}: SummaryProps) {
  const large = useLargeTextLayout()
  return (
    <View className="gap-2 py-2" testID={testID}>
      {top}
      {label || pill ? (
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          {label ? (
            <Text className="shrink text-sm text-muted-foreground">
              {label}
            </Text>
          ) : null}
          {pill ? (
            <StatusPill
              label={pill.label}
              tone={
                pill.tone === "offline"
                  ? "warn"
                  : pill.tone === "synced"
                    ? "ok"
                    : "muted"
              }
            />
          ) : null}
        </View>
      ) : null}
      {amountContent}
      {title || amount ? (
        <Text
          accessibilityRole="header"
          className={
            amount
              ? "text-[32px] font-bold tracking-tight tabular-nums text-foreground"
              : "text-[26px] font-bold tracking-tight text-foreground"
          }
        >
          {amount ?? title}
        </Text>
      ) : null}
      {sub ? (
        <Text className="text-sm text-muted-foreground">{sub}</Text>
      ) : null}
      {stats?.length ? (
        <View
          className={
            large
              ? "mt-2 gap-3 border-t border-border pt-3"
              : "mt-2 flex-row gap-3 border-t border-border pt-3"
          }
        >
          {stats.map(({ label, value }) => (
            <View
              key={label}
              accessible
              accessibilityLabel={`${label}: ${value}`}
              className={large ? "gap-1" : "min-w-0 flex-1 gap-1"}
            >
              <Text className="text-xs text-muted-foreground">{label}</Text>
              <Text className="text-base font-semibold tabular-nums text-foreground">
                {value}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {children}
      {cta ? (
        <ActionButton
          className="mt-2"
          icon={cta.icon}
          onPress={cta.onPress}
          testID={cta.testID}
        >
          {cta.label}
        </ActionButton>
      ) : null}
    </View>
  )
}
