import { ActionButton } from "@/components/mobile/action-button"
import { HomeAskBar } from "@/components/mobile/assistant/home-ask-bar"
import {
  CATALOG_AVATAR_TINT,
  CatalogAvatar,
} from "@/components/mobile/catalog/catalog-avatar"
import { selectCatalogAvatar } from "@/components/mobile/catalog/catalog-avatar-model"
import type { CatalogRow } from "@/components/mobile/catalog/catalog-presentation"
import { catalogAvatarTint } from "@/components/mobile/catalog/catalog-shelf-model"
import {
  type GreenTillHomeStage,
  firstOrderCatalogStepSub,
  homeMoney,
} from "@/components/mobile/dashboard/green-till-home-model"
import {
  HeroCard,
  type HeroPill,
  type HeroStat,
} from "@/components/mobile/green-till/hero-card"
import {
  type AttentionItem,
  GhostPreview,
  NudgeCard,
  QuickActionRow,
  SectionHeader,
  type SetupStep,
  SetupSteps,
  type StatusPillTone,
} from "@/components/mobile/green-till/kit"
import { SetupAssistantEntry } from "@/components/mobile/setup-assistant/setup-assistant-entry"
import { OwnerSignupHomeCards } from "@/components/mobile/sign-up/owner-signup-home-cards"
import { StatusBanner } from "@/components/mobile/status-banner"
import { OnlineStoreHomeCard } from "@/components/mobile/storefront/online-store-home-card"
import { Icon, type IconKeys } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { useSalesValueMotion } from "@/hooks/use-sales-value-motion"
import type { GreenTillTint } from "@/lib/green-till-theme"
import { cn } from "@/lib/utils"
import { useIsFocused } from "@react-navigation/native"
import { type ReactNode, useState } from "react"
import { ScrollView } from "react-native"
import { LagoonHomeArt, SALES_HEIGHT, useHomeGutter } from "./lagoon-home-art"
import { AttentionLedger, OrderLedger } from "./lagoon-ledger"

export type HomeRecentOrder = {
  amount: string
  avatar: { icon?: IconKeys; initials?: string; tint: GreenTillTint }
  customer: string
  id: string
  meta: string
  onPress: () => void
  pill: { icon?: IconKeys; label: string; tone: StatusPillTone }
}

export type HomeSales =
  | { status: "loading" }
  | { status: "unavailable" }
  | {
      status: "ready" | "cached"
      amount: string
      /**
       * The confirmed total behind `amount`, for the count-up. `scopeKey`
       * names the business/Store/role/day it belongs to.
       */
      value?: { minor: number; currencyCode: string; scopeKey: string }
      asOf?: string
      delta: { direction: "up" | "down"; value: string } | null
      orderCount: number
      partial: boolean
      stats: HeroStat[]
    }

export type GreenTillOwnerHomeProps = {
  /** Questions from Home's own figures for the Ask bar's chips. */
  askQuestions: string[]
  attention: AttentionItem[]
  blocked?: {
    icon: IconKeys
    message: string
    onRetry?: () => void
    title: string
  }
  businessName: string
  /** A few sellable items for the first-order Home (Workshop 01, first order). */
  catalogPreview?: {
    items: CatalogRow[]
    onOpen: (id: string) => void
    onSeeAll: () => void
  }
  /** Active items in the business, from `catalog.count` (first-order step). */
  activeItemCount?: number
  isOffline: boolean
  onAddItem: () => void
  onInviteTeam?: () => void
  onNewSale: () => void
  onOrders: () => void
  onPayment: () => void
  onStockIn: () => void
  onSync: () => void
  pendingCommandCount: number
  paymentNotifications?: ReactNode
  recentOrders: HomeRecentOrder[]
  recentState: "empty" | "loaded" | "loading" | "unavailable"
  sales: HomeSales
  stage: GreenTillHomeStage
  team?: {
    error: string | null
    onDismiss: () => void
    saving: boolean
  }
}

/** Lagoon Home for owners and managers. */
type ConfirmedSales = Extract<HomeSales, { amount: string }>

/**
 * The sales hero with Home's confirmed total counting from the last shown
 * value to the new one (Workshop mobile/home-sales-motion 01). Screen readers
 * hear the final amount, never the frames in between.
 */
function SalesHeroCard({
  sales,
  label,
  pill,
  testID,
  onPress,
  hidden,
  onToggle,
  unit,
}: {
  sales: ConfirmedSales
  label: string
  pill: HeroPill
  testID: string
  onPress: () => void
  hidden: boolean
  onToggle: () => void
  unit: "order" | "sale"
}) {
  const shown = useSalesValueMotion(sales.value, useIsFocused())
  const large = useLargeTextLayout()
  const gutter = useHomeGutter()
  const amount =
    sales.value && shown !== undefined
      ? homeMoney(shown, sales.value.currencyCode)
      : sales.amount
  const unpaid = sales.stats.find((stat) => stat.label === "Unpaid")
  const count = sales.orderCount
  const summary = [
    sales.status === "cached" ? "Cached figures" : null,
    sales.asOf ? `as of ${sales.asOf}` : null,
    `${count} ${unit}${count === 1 ? "" : "s"}${sales.partial ? " (partial)" : ""}`,
    unpaid && !hidden ? `${unpaid.value} due` : null,
  ]
    .filter(Boolean)
    .join(" · ")
  return (
    <View
      testID={testID}
      style={{
        marginHorizontal: -gutter,
        paddingHorizontal: gutter,
        minHeight: SALES_HEIGHT,
        paddingBottom: 114,
      }}
    >
      <LagoonHomeArt />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={hidden ? "Show sales" : "Hide sales"}
        haptic
        onPress={onToggle}
        className="min-h-12 flex-row items-center gap-2 self-start -mt-2"
      >
        <Text className="text-base font-medium">{label}</Text>
        <Icon
          name={hidden ? "EyeOff" : "Eye"}
          className="size-[19px] text-foreground"
        />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[
          label,
          hidden ? "Hidden" : sales.amount,
          summary,
        ].join(", ")}
        haptic
        onPress={onPress}
        className="items-start gap-1"
      >
        <Text
          accessibilityRole="header"
          accessibilityLabel={hidden ? "Hidden" : sales.amount}
          adjustsFontSizeToFit={!large}
          numberOfLines={large ? undefined : 1}
          className="max-w-full text-[48px] font-bold leading-[52px] tracking-[-2.64px] tabular-nums"
        >
          {hidden ? "••••" : amount}
        </Text>
        <View className="flex-row items-center gap-1">
          <Text className="shrink text-[15px] font-medium leading-5">
            {summary}
          </Text>
          <Icon className="size-[15px] text-foreground" name="ChevronRight" />
        </View>
      </Pressable>
      {pill.tone !== "synced" ? (
        <Text className="text-sm font-semibold">{pill.label}</Text>
      ) : null}
    </View>
  )
}

function SalesDetails({
  sales,
  hidden,
  pill,
}: { sales: ConfirmedSales; hidden: boolean; pill: HeroPill }) {
  const large = useLargeTextLayout()
  return (
    <View className="mt-5 border-y border-border py-3 gap-3">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Text className="text-base font-semibold">{pill.label}</Text>
        {sales.status === "ready" && sales.delta && !hidden ? (
          <Text className="text-sm text-muted-foreground">
            {sales.delta.direction === "up" ? "↑" : "↓"} {sales.delta.value} vs
            yesterday
          </Text>
        ) : null}
      </View>
      {sales.stats.length ? (
        <View className={large ? "gap-3" : "flex-row gap-2"}>
          {sales.stats.map((stat) => (
            <View key={stat.label} className={large ? "" : "flex-1"}>
              <Text className="text-sm text-muted-foreground">
                {stat.label}
              </Text>
              <Text
                className="text-base font-semibold tabular-nums"
                adjustsFontSizeToFit={!large}
                numberOfLines={large ? undefined : 1}
              >
                {hidden ? "••••" : stat.value}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  )
}

export function GreenTillOwnerHome(props: GreenTillOwnerHomeProps) {
  if (props.stage === "loading") return <HomeSkeleton />
  if (props.stage === "blocked" && props.blocked)
    return (
      <StatusBanner
        actionLabel={props.blocked.onRetry ? "Try again" : undefined}
        icon={props.blocked.icon}
        message={props.blocked.message}
        onActionPress={props.blocked.onRetry}
        title={props.blocked.title}
        tone="warning"
      />
    )
  if (props.stage === "setup" || props.stage === "first-order")
    return (
      <View>
        <SetupHome {...props} />
        <OnlineStoreHomeCard placement="top" />
        <OnlineStoreHomeCard placement="bottom" />
        <OwnerSignupHomeCards />
      </View>
    )
  return (
    <View>
      <EverydayHome {...props} />
      <OnlineStoreHomeCard placement="bottom" />
      <OwnerSignupHomeCards />
    </View>
  )
}

function EverydayHome(props: GreenTillOwnerHomeProps) {
  const { sales } = props
  const [hidden, setHidden] = useState(false)
  const syncPill = props.isOffline
    ? { label: "Offline", tone: "offline" as const }
    : props.pendingCommandCount > 0
      ? { label: `${props.pendingCommandCount} waiting`, tone: "busy" as const }
      : { label: "Synced", tone: "synced" as const }
  return (
    <View>
      {sales.status === "loading" ? (
        <HeroSkeleton />
      ) : sales.status === "unavailable" ? (
        <HeroCard
          label="Today’s sales"
          pill={syncPill}
          sub="Sales are unavailable right now. Pull down to try again."
          title="—"
        />
      ) : (
        <SalesHeroCard
          sales={sales}
          label="Today’s sales"
          unit="order"
          pill={syncPill}
          testID="home-sales-hero"
          onPress={props.onOrders}
          hidden={hidden}
          onToggle={() => setHidden((value) => !value)}
        />
      )}

      {props.isOffline || props.pendingCommandCount > 0 ? (
        <StatusBanner
          className="mt-3"
          icon="WifiOff"
          linkLabel="View"
          message={
            props.isOffline
              ? "New sales still work. They upload when you reconnect."
              : "They upload in the background."
          }
          onLinkPress={props.onSync}
          title={`${props.pendingCommandCount} ${props.pendingCommandCount === 1 ? "change" : "changes"} waiting to sync`}
          tone="warning"
        />
      ) : null}

      {props.attention.length > 0 && !props.isOffline ? (
        <AttentionLedger items={props.attention} hidden={hidden} />
      ) : null}

      <OnlineStoreHomeCard placement="top" />
      {props.isOffline ? null : props.paymentNotifications}

      <SectionHeader
        actionLabel="See all"
        onAction={props.onOrders}
        title="Recent orders"
      />
      <RecentOrdersCard
        hidden={hidden}
        orders={props.recentOrders}
        state={props.recentState}
      />

      {"amount" in sales ? (
        <SalesDetails sales={sales} hidden={hidden} pill={syncPill} />
      ) : null}
      <QuickActionRow
        actions={[
          {
            gold: true,
            icon: "Plus",
            label: "New sale",
            onPress: props.onNewSale,
            testID: "home-quick-new-sale",
          },
          { icon: "Package", label: "Add item", onPress: props.onAddItem },
          { icon: "Wallet", label: "Payment", onPress: props.onPayment },
          { icon: "Download", label: "Stock in", onPress: props.onStockIn },
        ]}
      />

      <HomeAskBar questions={props.askQuestions} />
      {props.team ? (
        <View>
          <NudgeCard
            actionLabel={props.onInviteTeam ? "Invite" : undefined}
            icon="UserPlus"
            onAction={props.onInviteTeam}
            sub="Optional · let staff record sales"
            testID="home-team-nudge"
            tint="lilac"
            title="Invite your team"
          />
          <Pressable
            accessibilityRole="button"
            className="min-h-11 items-center justify-center"
            disabled={props.team.saving}
            onPress={props.team.onDismiss}
          >
            <Text className="text-xs text-muted-foreground">
              {props.team.saving ? "Saving…" : "I work on my own"}
            </Text>
          </Pressable>
          {props.team.error ? (
            <Text className="text-center text-xs text-destructive">
              {props.team.error}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

function RecentOrdersCard({
  hidden,
  orders,
  state,
}: {
  hidden: boolean
  orders: HomeRecentOrder[]
  state: GreenTillOwnerHomeProps["recentState"]
}) {
  if (state === "loading") return <RowsSkeleton />
  if (state === "unavailable")
    return (
      <StatusBanner
        icon="TriangleAlert"
        message="Recent orders could not load. Pull down to try again."
        tone="warning"
      />
    )
  if (state === "empty" || !orders.length)
    return (
      <StatusBanner
        icon="Receipt"
        message="Orders you record will appear here."
        tone="muted"
      />
    )
  return <OrderLedger orders={orders} hidden={hidden} />
}

function SetupHome(props: GreenTillOwnerHomeProps) {
  const first = props.stage === "first-order"
  const steps: SetupStep[] = [
    {
      key: "catalog",
      onPress: first ? undefined : props.onAddItem,
      state: first ? "done" : "now",
      sub: first
        ? firstOrderCatalogStepSub(props.activeItemCount)
        : "An item or service with a price",
      title: "Add what you sell",
    },
    {
      key: "order",
      onPress: props.onNewSale,
      state: first ? "now" : "todo",
      sub: first
        ? "Takes about a minute"
        : "Pick catalog items or type a price",
      title: "Take your first order",
    },
  ]
  if (props.onInviteTeam)
    steps.push({
      icon: "UserPlus",
      key: "team",
      onPress: props.onInviteTeam,
      state: "todo",
      sub: "Optional · do it any time",
      title: "Invite your team",
    })
  return (
    <View>
      <HeroCard
        cta={{
          icon: first ? "Receipt" : "Plus",
          label: first ? "Take your first order" : "Add an item or service",
          onPress: first ? props.onNewSale : props.onAddItem,
          testID: "home-setup-cta",
        }}
        label={`Getting started · ${first ? 1 : 0} of 2`}
        pill={
          props.isOffline
            ? { label: "Offline", tone: "offline" }
            : { label: "Synced", tone: "synced" }
        }
        progress={{ done: first ? 1 : 0, total: 2 }}
        sub={
          first
            ? "Your catalog is set. Record your first sale to start tracking money in."
            : "Two essentials and you can take your first order."
        }
        testID="home-setup-hero"
        title={
          first
            ? "You’re ready for your first customer"
            : `Let’s get ${props.businessName} selling`
        }
      />
      {!first ? (
        <View className="py-3">
          <SetupAssistantEntry />
        </View>
      ) : null}
      <SetupSteps steps={steps} />
      {first && props.catalogPreview?.items.length ? (
        <CatalogCarousel {...props.catalogPreview} />
      ) : null}
      {props.isOffline ? null : props.paymentNotifications}
      <GhostPreview message="Today’s sales will appear here after your first order." />
    </View>
  )
}

function CatalogCarousel({
  items,
  onOpen,
  onSeeAll,
}: NonNullable<GreenTillOwnerHomeProps["catalogPreview"]>) {
  return (
    <View>
      <SectionHeader
        actionLabel="See all"
        onAction={onSeeAll}
        title="Your catalog"
      />
      <ScrollView
        contentContainerStyle={{
          gap: 10,
          paddingBottom: 6,
          paddingHorizontal: 18,
        }}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, marginHorizontal: -18 }}
      >
        {items.map((item) => {
          const tint = catalogAvatarTint(item.name, item.kind)
          return (
            <View className="rounded-[18px] bg-card shadow-sm" key={item.id}>
              <Pressable
                accessibilityLabel={`Open ${item.name}, ${item.priceLabel}, ${item.availabilityLabel}`}
                accessibilityRole="button"
                className="w-[130px] rounded-[18px] p-2.5"
                haptic
                onPress={() => onOpen(item.id)}
                transition
              >
                <View
                  className={cn(
                    "mb-2 h-[66px] items-center justify-center overflow-hidden rounded-xl",
                    CATALOG_AVATAR_TINT[tint].bg,
                  )}
                >
                  <CatalogAvatar
                    media={item.avatar ?? selectCatalogAvatar(item)}
                    name={item.name}
                    service={item.kind === "service"}
                    tint={tint}
                  />
                </View>
                <Text
                  className="text-[13px] font-bold text-foreground"
                  numberOfLines={1}
                >
                  {item.name}
                </Text>
                <Text
                  className="text-[11.5px] text-muted-foreground"
                  numberOfLines={2}
                >
                  {item.priceLabel} · {item.availabilityLabel}
                </Text>
              </Pressable>
            </View>
          )
        })}
      </ScrollView>
    </View>
  )
}

function HeroSkeleton() {
  return (
    <View
      accessibilityLabel="Loading today’s sales"
      accessible
      className="h-[196px] animate-pulse rounded-[26px] bg-muted"
    />
  )
}

function RowsSkeleton() {
  return (
    <View
      accessibilityLabel="Loading recent orders"
      accessible
      className="gap-3 rounded-[20px] bg-card px-3.5 py-3 shadow-sm"
    >
      {[0, 1, 2].map((row) => (
        <View className="flex-row items-center gap-3" key={row}>
          <View className="size-[38px] animate-pulse rounded-full bg-muted" />
          <View className="flex-1 gap-1.5">
            <View className="h-3.5 w-2/3 animate-pulse rounded bg-muted" />
            <View className="h-3 w-1/2 animate-pulse rounded bg-muted" />
          </View>
        </View>
      ))}
    </View>
  )
}

function HomeSkeleton() {
  return (
    <View className="gap-4">
      <HeroSkeleton />
      <View className="flex-row gap-1.5">
        {[0, 1, 2, 3].map((tile) => (
          <View className="flex-1 items-center" key={tile}>
            <View className="size-[54px] animate-pulse rounded-[18px] bg-muted" />
          </View>
        ))}
      </View>
      <RowsSkeleton />
    </View>
  )
}

export type GreenTillRepHomeProps = {
  askQuestions: string[]
  isOffline: boolean
  onCloseout: () => void
  onCustomers?: () => void
  onNewSale: () => void
  onSales: () => void
  onStockIn?: () => void
  onSync: () => void
  pendingCommandCount: number
  paymentNotifications?: ReactNode
  recentOrders: HomeRecentOrder[]
  recentState: GreenTillOwnerHomeProps["recentState"]
  sales: HomeSales
}

/** Lagoon Home for sales reps: their own sales today. */
export function GreenTillRepHome(props: GreenTillRepHomeProps) {
  const { sales } = props
  const [hidden, setHidden] = useState(false)
  const pill = props.isOffline
    ? { label: "Offline", tone: "offline" as const }
    : props.pendingCommandCount > 0
      ? { label: `${props.pendingCommandCount} waiting`, tone: "busy" as const }
      : { label: "Synced", tone: "synced" as const }
  const tiles = [
    props.onCustomers
      ? {
          icon: "Users" as const,
          label: "Customers",
          onPress: props.onCustomers,
        }
      : null,
    {
      icon: "ClipboardList" as const,
      label: "Closeout",
      onPress: props.onCloseout,
    },
    props.onStockIn
      ? {
          icon: "Download" as const,
          label: "Stock in",
          onPress: props.onStockIn,
        }
      : null,
    { icon: "RefreshCw" as const, label: "Sync", onPress: props.onSync },
  ].filter((tile) => tile !== null)
  return (
    <View>
      {sales.status === "loading" ? (
        <HeroSkeleton />
      ) : sales.status === "unavailable" ? (
        <HeroCard
          label="Your sales today"
          pill={pill}
          sub="Your sales are unavailable right now. Pull down to try again."
          title="—"
        />
      ) : (
        <>
          <SalesHeroCard
            sales={sales}
            label="Your sales today"
            unit="sale"
            pill={pill}
            testID="rep-sales-hero"
            onPress={props.onSales}
            hidden={hidden}
            onToggle={() => setHidden((value) => !value)}
          />
          <View className="mt-4">
            <ActionButton
              icon="Plus"
              onPress={props.onNewSale}
              testID="rep-start-sale"
            >
              Start a sale
            </ActionButton>
          </View>
          <SalesDetails sales={sales} hidden={hidden} pill={pill} />
        </>
      )}
      <HomeAskBar questions={props.askQuestions} />
      {props.isOffline || props.pendingCommandCount > 0 ? (
        <StatusBanner
          className="mt-3"
          icon="WifiOff"
          linkLabel="View"
          message="New sales still work. They upload when you reconnect."
          onLinkPress={props.onSync}
          title={`${props.pendingCommandCount} ${props.pendingCommandCount === 1 ? "sale" : "sales"} waiting to sync`}
          tone="warning"
        />
      ) : null}
      <QuickActionRow actions={tiles} />
      {props.isOffline ? null : props.paymentNotifications}
      <NudgeCard
        actionLabel="Start"
        icon="Clock"
        onAction={props.onCloseout}
        sub="Count cash and stock in your custody"
        testID="rep-closeout-nudge"
        tint="amber"
        title="Close out before you leave"
      />
      <SectionHeader
        actionLabel="See all"
        onAction={props.onSales}
        title="Your sales"
      />
      <RecentOrdersCard
        hidden={hidden}
        orders={props.recentOrders}
        state={props.recentState}
      />
    </View>
  )
}
