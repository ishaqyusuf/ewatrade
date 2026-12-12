import {
  type AttentionItem,
  StatusPill,
} from "@/components/mobile/green-till/kit"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { cn } from "@/lib/utils"
import type { HomeRecentOrder } from "./green-till-home"

export function AttentionLedger({
  items,
  hidden,
}: { items: AttentionItem[]; hidden: boolean }) {
  const large = useLargeTextLayout()
  return (
    <View>
      <Text
        accessibilityRole="header"
        className="mt-5 mb-2 text-[21px] font-bold tracking-tight leading-[26px]"
      >
        Needs attention
      </Text>
      {items.map((item, index) => {
        const due = item.key === "unpaid"
        return (
          <Pressable
            key={item.key}
            accessibilityRole={item.onPress ? "button" : undefined}
            disabled={!item.onPress}
            onPress={item.onPress}
            haptic
            className={cn(
              "min-h-[52px] flex-row items-center gap-3 py-2",
              index > 0 && "border-t border-border",
            )}
          >
            <Icon className="size-[24px] text-primary" name={item.icon} />
            <View
              className={cn(
                "flex-1 gap-1",
                due && !large && "flex-row items-center justify-between",
              )}
            >
              <Text
                className={cn(
                  "text-base font-medium",
                  due && !large && "flex-1",
                )}
              >
                {item.title}
              </Text>
              <Text
                className={
                  due
                    ? "shrink text-base font-bold tabular-nums"
                    : "text-sm text-muted-foreground"
                }
              >
                {due
                  ? hidden
                    ? "••••"
                    : item.sub.replace(/ to collect$/, "")
                  : item.sub}
              </Text>
            </View>
            {item.onPress ? (
              <Icon
                name="ChevronRight"
                className="size-4 text-muted-foreground"
              />
            ) : null}
          </Pressable>
        )
      })}
    </View>
  )
}

export function OrderLedger({
  orders,
  hidden,
}: { orders: HomeRecentOrder[]; hidden: boolean }) {
  const large = useLargeTextLayout()
  return (
    <View>
      {orders.map((order, index) => {
        const amount = hidden ? "••••" : order.amount

        const bag = !!order.avatar.icon
        return (
          <Pressable
            key={order.id}
            accessibilityLabel={[
              order.customer,
              order.meta,
              amount,
              order.pill.label,
            ].join(", ")}
            accessibilityRole="button"
            onPress={order.onPress}
            haptic
            className="flex-row items-center gap-3.5 active:opacity-70"
          >
            <View
              className={cn(
                "size-[42px] items-center justify-center rounded-full",
                bag ? "bg-muted" : index % 2 ? "bg-tint-mint" : "bg-tint-lilac",
              )}
            >
              {bag ? (
                <Icon
                  name="ShoppingBag"
                  className="size-5 text-muted-foreground"
                />
              ) : (
                <Text
                  maxFontSizeMultiplier={1.2}
                  className={cn(
                    "text-sm font-semibold",
                    index % 2
                      ? "text-tint-mint-foreground"
                      : "text-tint-lilac-foreground",
                  )}
                >
                  {order.avatar.initials}
                </Text>
              )}
            </View>
            <View
              className={cn(
                "min-h-[68px] flex-1 justify-center gap-2 border-b border-border py-2",
                !large && "flex-row items-center",
              )}
            >
              <View className={cn("gap-1", !large && "min-w-0 flex-1")}>
                <Text className="text-base font-semibold">
                  {order.customer}
                </Text>
                <Text className="text-sm leading-5 text-muted-foreground">
                  {order.meta}
                </Text>
              </View>
              <View className={cn("gap-1", !large && "max-w-[48%] items-end")}>
                <Text className="text-base font-bold tabular-nums">
                  {amount}
                </Text>
                <StatusPill {...order.pill} />
              </View>
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}
