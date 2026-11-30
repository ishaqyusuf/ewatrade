import { RowDivider } from "@/components/mobile/green-till/kit"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { cn } from "@/lib/utils"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { Children, Fragment, type ReactNode, isValidElement } from "react"
import { View } from "react-native"

/** Small caps label above a group of report rows ("Assets", "Accounts"). */
export function ReportCaption({ children }: { children: string }) {
  return (
    <Text className="px-1 pt-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
      {children}
    </Text>
  )
}

/**
 * Unpadded clipped card for report rows: each row owns its padding so the
 * pressed overlay reaches both edges, and rows after the first draw an inset
 * divider.
 */
export function ReportRows({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children).filter(isValidElement)
  if (!rows.length) return null
  return (
    <View className="rounded-[20px] bg-card shadow-sm">
      <View className="overflow-hidden rounded-[20px]">
        {rows.map((row, index) => (
          <Fragment key={row.key ?? index}>
            <View>
              {index > 0 ? <RowDivider position="top" /> : null}
              {row}
            </View>
          </Fragment>
        ))}
      </View>
    </View>
  )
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
    <View className="gap-1 rounded-[20px] bg-card px-4 py-3.5 shadow-sm">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Text className="text-sm font-semibold [-rn-line-height:20] text-muted-foreground">
          {label}
        </Text>
        {badge}
      </View>
      <Text className="text-2xl font-extrabold [-rn-line-height:32] text-foreground">
        {formatFinanceMoney(amount, currency)}
      </Text>
    </View>
  )
}

export function ReportNote({ children }: { children: string }) {
  return (
    <Text className="px-1 text-xs [-rn-line-height:18] text-muted-foreground">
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
      <Text className="px-1 text-lg font-bold">{title}</Text>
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
          "text-sm [-rn-line-height:20] text-foreground",
          !largeText && "min-w-0 flex-1",
          total && "font-bold",
        )}
      >
        {label}
      </Text>
      <Text
        className={cn(
          "[-rn-line-height:22]",
          total ? "text-base font-extrabold" : "text-sm font-semibold",
          negative ? "text-destructive" : "text-foreground",
          !largeText && "text-right",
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
      className="min-h-12 flex-row items-center gap-2 px-3.5 py-3"
      onPress={onPress}
    >
      {content}
      <Icon className="size-[16px] text-muted-foreground" name="ChevronRight" />
    </Pressable>
  ) : (
    <View className="min-h-12 flex-row items-center px-3.5 py-3">
      {content}
    </View>
  )
}
