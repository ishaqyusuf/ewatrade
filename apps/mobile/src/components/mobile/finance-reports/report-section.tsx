import { ListCard } from "@/components/mobile/green-till/kit"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { cn } from "@/lib/utils"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { Children, type ReactNode, isValidElement } from "react"
import { View } from "react-native"

export function ReportCaption({ children }: { children: string }) {
  return (
    <Text variant="h3" className="pt-2">
      {children}
    </Text>
  )
}

export function ReportRows({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children).filter(isValidElement)
  return rows.length ? <ListCard>{rows}</ListCard> : null
}

/** The report's key figure ("Net profit ₦184,500"), with an optional badge. */
export function ReportLead({
  amount,
  badge,
  currency,
  label,
}: {
  amount: string
  badge?: ReactNode
  currency: string
  label: string
}) {
  return (
    <View className="gap-1 border-b border-border py-4">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Text className="text-sm font-semibold [-rn-line-height:20] text-muted-foreground">
          {label}
        </Text>
        {badge}
      </View>
      <Text className="text-[30px] font-bold tabular-nums [-rn-line-height:36] text-foreground">
        {formatFinanceMoney(amount, currency)}
      </Text>
    </View>
  )
}

export function ReportNote({ children }: { children: string }) {
  return (
    <Text className="text-sm [-rn-line-height:20] text-muted-foreground">
      {children}
    </Text>
  )
}

/** Kept for the account-entries screen: a titled stack of report content. */
export function ReportSection({
  title,
  children,
}: { title: string; children: ReactNode }) {
  return (
    <View className="gap-3">
      <Text variant="h3">{title}</Text>
      {children}
    </View>
  )
}

export function ReportAmount({
  label,
  amount,
  currency,
  onPress,
  total = false,
}: {
  label: string
  amount: string
  currency: string
  onPress?: () => void
  total?: boolean
}) {
  const largeText = useLargeTextLayout()
  const money = formatFinanceMoney(amount, currency)
  const negative = amount.trim().startsWith("-")
  const content = (
    <View
      className={cn(
        "min-w-0 flex-1",
        largeText ? "gap-0.5" : "flex-row items-center gap-3",
      )}
    >
      <Text
        className={cn(
          "text-base [-rn-line-height:22] text-foreground",
          !largeText && "min-w-0 flex-1",
          total && "font-bold",
        )}
      >
        {label}
      </Text>
      <Text
        className={cn(
          "text-base tabular-nums [-rn-line-height:22]",
          total ? "font-bold" : "font-semibold",
          negative ? "text-destructive" : "text-foreground",
          !largeText && "max-w-[55%] text-right",
        )}
      >
        {money}
      </Text>
    </View>
  )
  // The chevron sits beside the label and amount so it never drops onto a
  // line of its own, and stays out of the spoken label.
  return onPress ? (
    <Pressable
      haptic
      accessibilityRole="button"
      accessibilityLabel={`View ${label} account entries, ${money}`}
      className="min-h-12 flex-row items-center gap-2 py-3"
      onPress={onPress}
    >
      {content}
      <Icon className="size-[16px] text-muted-foreground" name="ChevronRight" />
    </Pressable>
  ) : (
    <View className="min-h-12 flex-row items-center py-3">{content}</View>
  )
}
