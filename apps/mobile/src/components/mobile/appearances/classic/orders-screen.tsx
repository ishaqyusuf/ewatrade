import { OrderSummary } from "@/components/mobile/appearances/classic/order-summary"
import {
  CommercePageHeader,
  type PendingCommerceOrder,
} from "@/components/mobile/commerce"
import { recordAvatar } from "@/components/mobile/dashboard/green-till-home-model"
import {
  GhostPreview,
  SetupSteps,
  StatusPill,
} from "@/components/mobile/green-till/kit"
import { SELECTION_LONG_PRESS_MS } from "@/components/mobile/list-selection/use-list-selection"
import {
  ledgerFulfillmentLine,
  ledgerItemsLabel,
  ledgerMoney,
  ledgerOrderPayment,
} from "@/components/mobile/orders/orders-ledger-model"
import type {
  OrdersFilterProps,
  OrdersMastheadProps,
  OrdersRowProps,
  OrdersScreenProps,
  OrdersSummaryProps,
} from "@/components/mobile/orders/orders-presentation"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColorScheme } from "@/hooks/use-color"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { GREEN_TILL_THEME } from "@/lib/green-till-theme"
import { cn } from "@/lib/utils"
import { formatMinorMoney } from "@ewatrade/utils"
import { StatusBar } from "expo-status-bar"
import { VariableContextProvider } from "nativewind"
import type { ReactNode } from "react"
import { useSafeAreaInsets } from "react-native-safe-area-context"

export function ClassicOrdersScreen({ children }: OrdersScreenProps) {
  const insets = useSafeAreaInsets()
  const { colorScheme } = useColorScheme()
  return (
    <VariableContextProvider
      value={{
        "--orders-list-top": insets.top + 20,
        "--orders-list-side": 0,
        "--orders-list-bottom": Math.max(insets.bottom + 116, 152),
        "--orders-safe-top": insets.top,
      }}
    >
      <View className="flex-1 bg-background" testID="admin-orders-screen">
        <StatusBar animated style={colorScheme === "dark" ? "light" : "dark"} />
        <View
          pointerEvents="none"
          className="absolute inset-x-0 top-0 z-[100] h-[var(--orders-safe-top)] bg-background"
        />
        {children}
      </View>
    </VariableContextProvider>
  )
}

export function ClassicOrdersMasthead({
  title = "Orders",
  onCustomersPress,
  onSelect,
  selecting,
  selectionDisabled,
  onLayout,
}: OrdersMastheadProps) {
  return (
    <View className="px-[18px]" onLayout={onLayout}>
      <CommercePageHeader
        title={title}
        action={
          // The selection top bar covers the header; keep these out of its way.
          <View
            className={cn(
              "flex-row items-center gap-2",
              selecting && "opacity-0",
            )}
            pointerEvents={selecting ? "none" : "auto"}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                selecting ? "Cancel selection" : "Select orders"
              }
              disabled={selectionDisabled}
              onPress={onSelect}
              className={cn(
                "min-h-11 flex-row items-center gap-1.5 px-2 active:bg-accent",
                selectionDisabled && "opacity-50",
              )}
            >
              <Icon
                className="size-[16px] text-foreground"
                name={selecting ? "X" : "CheckSquare"}
              />
              <Text className="text-base font-semibold text-foreground">
                {selecting ? "Cancel" : "Select"}
              </Text>
            </Pressable>
            <Pressable
              accessibilityLabel="Open customers"
              accessibilityRole="button"
              className="size-12 items-center justify-center rounded-full active:bg-accent"
              haptic
              onPress={onCustomersPress}
            >
              <Icon className="size-[20px] text-foreground" name="Users" />
            </Pressable>
          </View>
        }
      />
    </View>
  )
}

export function ClassicOrdersSummary({
  orders,
  totalCount,
  dateFilter,
  onDateChange,
  isOffline,
  savedAt,
  loading,
  report,
}: OrdersSummaryProps) {
  // Large text: the four periods sit two by two so "30 days" and
  // "All time" are not cut short.
  const largeText = useLargeTextLayout()
  if (loading)
    return (
      <View className="gap-3 px-[18px]">
        <SkeletonGroup accessibilityLabel="Loading sales">
          <Skeleton height={164} radius={8} />
        </SkeletonGroup>
      </View>
    )
  return (
    <View className="px-[18px]">
      <OrderSummary
        label={
          isOffline || !report
            ? `${isOffline ? "Saved" : "Loading"} · ${PERIOD_LABEL[dateFilter]}`
            : `Sales · ${PERIOD_LABEL[dateFilter]}`
        }
        amount={
          isOffline
            ? ledgerMoney(orders)
            : report?.mixedCurrencies
              ? "Mixed currencies"
              : report
                ? wholeMoney(report.orderValueMinor, report.currencyCode)
                : "—"
        }
        sub={
          isOffline
            ? `Saved orders${savedAt ? ` · ${savedAt}` : ""}`
            : report
              ? `${report.orderCount} ${report.orderCount === 1 ? "order" : "orders"}${report.partial ? " · latest orders only" : ""}`
              : "Counting sales…"
        }
        pill={{
          label: isOffline ? "Offline" : "Synced",
          tone: isOffline ? "offline" : "synced",
        }}
        stats={
          isOffline
            ? [
                {
                  label: "Saved orders",
                  value: String(totalCount ?? orders.length),
                },
                {
                  label: "Unpaid",
                  value: ledgerMoney(orders, "balanceDueMinor"),
                  accent: true,
                },
              ]
            : [
                {
                  label: "Orders",
                  value: report ? String(report.orderCount) : "—",
                },
                {
                  label: "Unpaid",
                  value:
                    report?.outstandingMinor === undefined
                      ? "—"
                      : report.mixedCurrencies
                        ? "Mixed"
                        : wholeMoney(
                            report.outstandingMinor,
                            report.currencyCode,
                          ),
                  accent: true,
                },
                {
                  label: "Avg order",
                  value: report?.mixedCurrencies
                    ? "Mixed"
                    : report?.orderCount
                      ? wholeMoney(
                          Math.round(
                            report.orderValueMinor / report.orderCount / 100,
                          ) * 100,
                          report.currencyCode,
                        )
                      : "—",
                },
              ]
        }
      >
        <View className="mt-1 flex-row flex-wrap gap-2">
          {(
            [
              ["today", "Today"],
              ["7_days", "7 days"],
              ["30_days", "30 days"],
              ["all", "All time"],
            ] as const
          ).map(([value, label]) => (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: dateFilter === value }}
              onPress={() => onDateChange?.(value)}
              className={cn(
                "min-h-12 items-center justify-center border-b-2",
                largeText ? "basis-[40%] grow" : "flex-1",
                dateFilter === value ? "border-primary" : "border-transparent",
              )}
            >
              <Text
                className={cn(
                  "text-sm font-semibold",
                  dateFilter === value
                    ? "text-primary"
                    : "text-muted-foreground",
                )}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      </OrderSummary>
    </View>
  )
}

export function ClassicOrdersSkeleton() {
  return (
    <SkeletonGroup accessibilityLabel="Loading orders">
      <View className="gap-3">
        {[1, 2, 3].map((key) => (
          <Skeleton key={key} height={66} radius={8} />
        ))}
      </View>
    </SkeletonGroup>
  )
}

export function ClassicFirstOrderGate({
  catalogReady,
  onAddItemPress,
  onPrimaryPress,
}: {
  catalogReady: boolean
  onAddItemPress: () => void
  onPrimaryPress: () => void
}) {
  return (
    <View className="gap-4">
      <OrderSummary
        label="Before your first order"
        title="Your first order is ready to start."
        sub="Record a sale — pick catalog items or type a price."
        cta={{
          label: "Create first order",
          onPress: onPrimaryPress,
        }}
      />
      <SetupSteps
        steps={[
          {
            key: "catalog",
            title: "Add what you sell",
            sub: "Optional — name it and set a price.",
            state: catalogReady ? "done" : "now",
            onPress: !catalogReady ? onAddItemPress : undefined,
          },
          {
            key: "sale",
            title: "Take the first order",
            sub: "Record payment and fulfilment together.",
            state: "now",
            onPress: onPrimaryPress,
          },
        ]}
      />
      <GhostPreview
        variant="rows"
        icon="ReceiptText"
        message="Your sales book will appear here."
      />
    </View>
  )
}

export function ClassicOrdersFilterRow<T extends string>({
  active,
  labels,
  onChange,
  values,
}: OrdersFilterProps<T>) {
  return (
    <View className="flex-row flex-wrap gap-x-5 border-b border-border">
      {values.map((value) => {
        const on = active === value
        const [, name = value, count] =
          /^(.*?)(?: (\d+))?$/.exec(labels?.[value] ?? value) ?? []
        return (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityLabel={labels?.[value] ?? value}
            accessibilityState={{ selected: on }}
            className={cn(
              "min-h-[48px] flex-row items-center gap-1 border-b-2",
              on ? "border-primary" : "border-transparent",
            )}
            haptic
            onPress={() => onChange(value)}
          >
            <Text
              className={cn(
                "text-sm font-semibold",
                on ? "text-primary" : "text-muted-foreground",
              )}
            >
              {name}
            </Text>
            {count ? (
              <Text
                className={cn(
                  "text-xs font-bold tabular-nums",
                  on ? "text-primary" : "text-muted-foreground",
                )}
              >
                {count}
              </Text>
            ) : null}
          </Pressable>
        )
      })}
    </View>
  )
}

export function ClassicOrdersRow({
  timeZone,
  order,
  onPress,
  onLongPress,
  selecting,
  selected,
  disabled,
  index,
  position = { first: true, last: true },
}: OrdersRowProps) {
  const largeText = useLargeTextLayout()
  const { colorScheme } = useColorScheme()
  const palette = GREEN_TILL_THEME[colorScheme]
  const cancelled = ["CANCELLED", "REFUNDED"].includes(order.status)
  const payment = cancelled
    ? {
        label: order.status === "REFUNDED" ? "Refunded" : "Cancelled",
        tone: "muted" as const,
      }
    : ledgerOrderPayment(order)
  const amount = wholeMoney(order.totalMinor, order.currencyCode)
  const avatar = recordAvatar(order.customerName ?? "", index)
  const fulfilment = cancelled ? null : ledgerFulfillmentLine(order.status)
  return (
    <View>
      <Pressable
        accessibilityRole={selecting ? "checkbox" : "button"}
        accessibilityLabel={`${selecting ? "Select" : "Open"} ${order.orderNumber}, ${order.customerName || "Walk-in"}, ${amount}, ${payment.label}, ${ledgerItemsLabel(order)}`}
        accessibilityState={{
          disabled,
          ...(selecting ? { checked: !!selected } : {}),
        }}
        accessibilityActions={
          onLongPress && !selecting
            ? [{ label: "Select", name: "longpress" }]
            : undefined
        }
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "longpress") onLongPress?.()
        }}
        delayLongPress={SELECTION_LONG_PRESS_MS}
        disabled={disabled}
        onLongPress={onLongPress}
        onPress={onPress}
        className="min-h-[66px] flex-row items-center gap-3 active:opacity-80"
      >
        <View
          style={{
            alignItems: "center",
            backgroundColor: palette[avatar.tint],
            borderRadius: 999,
            height: 42,
            justifyContent: "center",
            width: 42,
          }}
        >
          {selecting && selected ? (
            <Icon
              className="size-[20px]"
              color={palette[`${avatar.tint}Foreground`]}
              name="CheckCircle2"
            />
          ) : "icon" in avatar ? (
            <Icon
              className="size-[19px]"
              color={palette[`${avatar.tint}Foreground`]}
              name="ShoppingBag"
            />
          ) : (
            <Text
              maxFontSizeMultiplier={1.3}
              style={{
                color: palette[`${avatar.tint}Foreground`],
                fontSize: 16,
                fontWeight: "800",
              }}
            >
              {avatar.initials}
            </Text>
          )}
        </View>
        <View
          className={cn(
            "min-h-[68px] min-w-0 flex-1 justify-center gap-2 py-2",
            !position.last && "border-b border-border",
            !largeText && "flex-row items-center",
          )}
        >
          <View className="min-w-0 flex-1 gap-1">
            <Text
              numberOfLines={1}
              className="text-base font-semibold text-foreground"
            >
              {order.customerName || "Walk-in customer"}
            </Text>
            <Text numberOfLines={1} className="text-sm text-muted-foreground">
              {`${new Date(order.createdAt).toLocaleTimeString([], { timeZone, hour: "numeric", minute: "2-digit" })} · ${order.orderNumber} · ${ledgerItemsLabel(order)}`}
            </Text>
            {fulfilment ? (
              <View className="flex-row items-center gap-1">
                <Icon
                  className="size-[13px]"
                  color={palette.skyForeground}
                  name={fulfilment.icon}
                />
                <Text
                  style={{
                    color: palette.skyForeground,
                    flexShrink: 1,
                    fontSize: 16,
                    fontWeight: "700",
                  }}
                >
                  {fulfilment.label}
                </Text>
              </View>
            ) : null}
          </View>
          <View className={cn("gap-1", !largeText && "max-w-[55%] items-end")}>
            <Text className="text-base font-bold tabular-nums text-foreground">
              {amount}
            </Text>
            <Text
              className={cn(
                "text-sm font-semibold",
                {
                  ok: "text-tint-mint-foreground",
                  warn: "text-tint-amber-foreground",
                  danger: "text-destructive",
                  muted: "text-muted-foreground",
                  info: "text-primary",
                }[payment.tone],
              )}
            >
              {payment.label}
            </Text>
          </View>
        </View>
      </Pressable>
    </View>
  )
}

const PERIOD_LABEL = {
  today: "Today",
  "7_days": "Last 7 days",
  "30_days": "Last 30 days",
  all: "All time",
} as const

const wholeMoney = (minor: number, currencyCode: string) =>
  formatMinorMoney(minor, currencyCode).replace(/\.00$/, "")

export function ClassicOrdersSection({ children }: { children: ReactNode }) {
  return <View className="gap-2 px-[18px]">{children}</View>
}

export function ClassicPendingOrderRow({
  order,
  onPress,
}: { order: PendingCommerceOrder; onPress: () => void }) {
  const largeText = useLargeTextLayout()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open queued order sync status"
      onPress={onPress}
      className="gap-2 border-b border-border py-3.5"
    >
      <View
        className={cn(
          "gap-2",
          !largeText && "flex-row items-center justify-between",
        )}
      >
        <View className="min-w-0 flex-1 gap-1">
          <Text className="text-base font-semibold text-foreground">
            {order.customerName || "Walk-in"}
          </Text>
          <Text className="text-sm text-muted-foreground">
            {order.lineCount} items · Queued order
          </Text>
        </View>
        <StatusPill label="Pending sync" tone="warn" />
      </View>
      <Text className="text-base font-semibold text-foreground">
        {order.displayTotal
          ? formatMinorMoney(
              order.displayTotal.amountMinor,
              order.displayTotal.currencyCode,
            ).replace(/\.00$/, "")
          : "Amount available after sync"}
      </Text>
    </Pressable>
  )
}
