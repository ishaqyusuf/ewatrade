import { MobileWorkflowChrome } from "@/components/mobile/appearances/workflow-chrome"
import { EmptyState } from "@/components/mobile/empty-state"
import { HeroCard } from "@/components/mobile/green-till/hero-card"
import { RecordRow, StatusPill } from "@/components/mobile/green-till/kit"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Skeleton } from "@/components/ui/skeleton"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColors } from "@/hooks/use-color"
import { cn } from "@/lib/utils"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useMemo, useState } from "react"
import { FlatList, RefreshControl } from "react-native"
import { formatShoppingMoney } from "../receipt/receipt-math"
import { ShoppingExportSheet } from "./shopping-export-sheet"
import {
  formatTripWhen,
  tripSpendMinor,
  tripStatusPill,
} from "./trip-presentation"

type TripRow = RouterOutputs["shopping"]["trips"]["list"]["trips"][number]
type Filter = "all" | "receipt" | "saved"

export function shoppingTripDetailHref(tripId: string) {
  return `/shopping/trips/${encodeURIComponent(tripId)}` as const
}

/**
 * Workshop shopping-trip 01 owner "Shopping trips": this month's spend hero,
 * All / Needs receipt / Saved chips and one row per trip (mall, runner, when,
 * items, total, status). Export CSV sits in the bar.
 */
export function OwnerTripsScreen() {
  const trpc = useTRPC()
  const router = useRouter()
  const colors = useColors()
  const [filter, setFilter] = useState<Filter>("all")
  const [exportOpen, setExportOpen] = useState(false)
  const access = useQuery(trpc.shopping.access.queryOptions())
  const trips = useInfiniteQuery(
    trpc.shopping.trips.list.infiniteQueryOptions(
      { limit: 50 },
      { getNextPageParam: (page) => page.nextCursor ?? undefined },
    ),
  )
  const all = useMemo(
    () => (trips.data?.pages ?? []).flatMap((page) => page.trips),
    [trips.data],
  )
  const currency =
    access.data?.business?.currencyCode ?? all[0]?.currencyCode ?? "NGN"
  const canManage = access.data?.canManage === true

  const now = new Date()
  const month = all.filter((trip) => {
    const started = new Date(trip.startedAt)
    return (
      started.getMonth() === now.getMonth() &&
      started.getFullYear() === now.getFullYear()
    )
  })
  const spend = month.reduce((sum, trip) => sum + tripSpendMinor(trip), 0)
  const needsReceipt = all.filter(
    (trip) => trip.status === "AWAITING_RECEIPT",
  ).length
  const differences = month.reduce(
    (sum, trip) =>
      sum +
      (trip.status === "RECONCILED" ? Math.abs(trip.differenceMinor ?? 0) : 0),
    0,
  )
  const shoppers = [...new Set(month.map((trip) => trip.shopper.name))]
  const shown = all.filter((trip) =>
    filter === "receipt"
      ? trip.status === "AWAITING_RECEIPT"
      : filter === "saved"
        ? trip.status === "RECONCILED"
        : true,
  )

  const close = () =>
    router.canGoBack() ? router.back() : router.replace("/shopping" as never)

  return (
    <MobileWorkflowChrome
      closeLabel="Close shopping trips"
      hideHeader={false}
      keyboardBottomOffset={0}
      onClose={close}
      title="Shopping trips"
      trailing={
        canManage && all.length ? (
          <View className="rounded-full bg-card shadow-sm">
            <Pressable
              accessibilityLabel="Export CSV"
              accessibilityRole="button"
              className="size-11 items-center justify-center rounded-full"
              haptic
              onPress={() => setExportOpen(true)}
              testID="shopping-trips-export"
            >
              <Icon
                className="size-[18px]"
                color={colors.foreground}
                name="Download"
              />
            </Pressable>
          </View>
        ) : undefined
      }
    >
      <FlatList
        contentContainerStyle={{ paddingBottom: 48, paddingHorizontal: 16 }}
        data={trips.isSuccess ? shown : []}
        keyExtractor={(trip) => trip.id}
        ListEmptyComponent={
          trips.isPending ? (
            <View className="gap-3">
              <Skeleton className="h-[62px] rounded-[20px]" />
              <Skeleton className="h-[62px] rounded-[20px]" />
            </View>
          ) : trips.isError ? (
            <StatusBanner
              actionLabel="Try again"
              message={trips.error.message}
              onActionPress={() => void trips.refetch()}
              title="Trips could not load"
              tone="warning"
            />
          ) : all.length ? (
            <Text className="py-6 text-center text-base text-muted-foreground">
              {filter === "receipt"
                ? "Every trip has its receipt."
                : "No saved trips yet."}
            </Text>
          ) : (
            <EmptyState
              icon="ShoppingBag"
              message="When your runner starts a trip, it shows here with what was bought and what it cost."
              title="No shopping trips yet"
            />
          )
        }
        ListHeaderComponent={
          all.length ? (
            <View className="gap-4 pb-3 pt-1">
              <HeroCard
                amount={formatShoppingMoney(spend, currency)}
                label={`Spent on shopping · ${now.toLocaleDateString("en-GB", { month: "long" })}`}
                stats={[
                  { label: "Trips", value: String(month.length) },
                  { label: "Needs receipt", value: String(needsReceipt) },
                  {
                    label: "Differences",
                    value: formatShoppingMoney(differences, currency),
                  },
                ]}
                sub={
                  month.length
                    ? `${month.length} trip${month.length === 1 ? "" : "s"} by ${shoppers.length > 2 ? `${shoppers.length} runners` : shoppers.join(" and ")}`
                    : "No trips this month yet"
                }
              />
              <View accessibilityRole="tablist" className="flex-row gap-2">
                <Chip
                  label="All"
                  onPress={() => setFilter("all")}
                  selected={filter === "all"}
                />
                <Chip
                  label={
                    needsReceipt
                      ? `Needs receipt · ${needsReceipt}`
                      : "Needs receipt"
                  }
                  onPress={() => setFilter("receipt")}
                  selected={filter === "receipt"}
                />
                <Chip
                  label="Saved"
                  onPress={() => setFilter("saved")}
                  selected={filter === "saved"}
                />
              </View>
            </View>
          ) : null
        }
        onEndReached={() => {
          if (trips.hasNextPage && !trips.isFetchingNextPage)
            void trips.fetchNextPage()
        }}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl
            onRefresh={() => void trips.refetch()}
            refreshing={trips.isRefetching && !trips.isFetchingNextPage}
          />
        }
        renderItem={({ item, index }) => (
          <TripListRow
            currency={currency}
            first={index === 0}
            last={index === shown.length - 1}
            onPress={() =>
              router.push(shoppingTripDetailHref(item.id) as never)
            }
            trip={item}
          />
        )}
      />
      {canManage ? (
        <ShoppingExportSheet
          onClose={() => setExportOpen(false)}
          open={exportOpen}
        />
      ) : null}
    </MobileWorkflowChrome>
  )
}

/** One card row; consecutive rows read as one rounded list card. */
function TripListRow({
  trip,
  currency,
  first,
  last,
  onPress,
}: {
  trip: TripRow
  currency: string
  first: boolean
  last: boolean
  onPress: () => void
}) {
  const pill = tripStatusPill(trip, currency)
  return (
    <View
      className={cn(
        "bg-card px-3.5",
        first && "rounded-t-[20px]",
        last && "rounded-b-[20px]",
      )}
    >
      {first ? null : <View className="h-px bg-border" />}
      <RecordRow
        accessibilityLabel={`${trip.mall.name}, ${trip.shopper.name}, ${pill.label}`}
        amount={formatShoppingMoney(tripSpendMinor(trip), currency)}
        avatar={{ icon: "Store", tint: "sky" }}
        meta={[
          `${trip.shopper.name} · ${formatTripWhen(trip.startedAt)}`,
          `${trip.itemCount} item${trip.itemCount === 1 ? "" : "s"}${trip.missingPriceLineCount ? ` · ${trip.missingPriceLineCount} without price` : ""}`,
        ]}
        onPress={onPress}
        status={<StatusPill label={pill.label} tone={pill.tone} />}
        testID={`shopping-trip-row-${trip.id}`}
        title={trip.mall.name}
      />
    </View>
  )
}

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string
  selected: boolean
  onPress: () => void
}) {
  return (
    <View
      className={cn(
        "overflow-hidden rounded-full",
        selected ? "bg-foreground" : "bg-card shadow-sm",
      )}
    >
      <Pressable
        accessibilityRole="tab"
        accessibilityState={{ selected }}
        className="min-h-9 justify-center px-3.5"
        haptic
        onPress={onPress}
      >
        <Text
          className={cn(
            "text-sm font-bold",
            selected ? "text-background" : "text-foreground",
          )}
        >
          {label}
        </Text>
      </Pressable>
    </View>
  )
}
