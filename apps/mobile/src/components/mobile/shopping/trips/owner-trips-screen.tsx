import { StatusPill } from "@/components/mobile/green-till/kit"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Skeleton } from "@/components/ui/skeleton"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useMemo, useState } from "react"
import { FlatList, RefreshControl } from "react-native"
import {
  FlatEmpty,
  FlatIconButton,
  FlatLead,
  FlatRow,
  FlatRowEnd,
  FlatScreen,
  FlatTabs,
  FlatTotal,
} from "../flat"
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
 * Owner "Shopping trips", flat (Workshop shopper-app 01 Plain rows): this
 * month's spend as the one total, All / Needs receipt / Saved tabs and one
 * plain row per trip (mall, runner, when, items, total, status). Export CSV
 * sits in the bar.
 */
export function OwnerTripsScreen() {
  const trpc = useTRPC()
  const router = useRouter()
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

  const monthName = now.toLocaleDateString("en-GB", { month: "long" })
  const monthSub = month.length
    ? [
        `${month.length} trip${month.length === 1 ? "" : "s"} by ${shoppers.length > 2 ? `${shoppers.length} runners` : shoppers.join(" and ")}`,
        needsReceipt ? `${needsReceipt} need a receipt` : null,
        differences
          ? `${formatShoppingMoney(differences, currency)} in differences`
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "No trips this month yet"

  return (
    <FlatScreen
      closeLabel="Close shopping trips"
      onClose={close}
      scroll={false}
      title="Shopping trips"
      trailing={
        canManage && all.length ? (
          <FlatIconButton
            icon="Download"
            label="Export CSV"
            onPress={() => setExportOpen(true)}
            testID="shopping-trips-export"
          />
        ) : undefined
      }
    >
      <FlatList
        contentContainerStyle={{ paddingBottom: 48 }}
        data={trips.isSuccess ? shown : []}
        keyExtractor={(trip) => trip.id}
        ListEmptyComponent={
          trips.isPending ? (
            <View className="gap-3 px-[18px] pt-2">
              <Skeleton className="h-[62px] rounded-[14px]" />
              <Skeleton className="h-[62px] rounded-[14px]" />
            </View>
          ) : trips.isError ? (
            <View className="px-[18px] pt-2">
              <StatusBanner
                actionLabel="Try again"
                message={trips.error.message}
                onActionPress={() => void trips.refetch()}
                title="Trips could not load"
                tone="warning"
              />
            </View>
          ) : all.length ? (
            <Text className="px-[18px] py-6 text-center text-[16px] text-muted-foreground">
              {filter === "receipt"
                ? "Every trip has its receipt."
                : "No saved trips yet."}
            </Text>
          ) : (
            <FlatEmpty
              icon="ShoppingBag"
              message="When your runner starts a trip, it shows here with what was bought and what it cost."
              title="No shopping trips yet"
            />
          )
        }
        ListHeaderComponent={
          all.length ? (
            <View>
              <FlatTotal
                amount={formatShoppingMoney(spend, currency)}
                label={`Spent on shopping · ${monthName}`}
                sub={monthSub}
              />
              <FlatTabs
                onChange={setFilter}
                tabs={[
                  { key: "all", label: "All" },
                  {
                    key: "receipt",
                    label: needsReceipt
                      ? `Needs receipt · ${needsReceipt}`
                      : "Needs receipt",
                  },
                  { key: "saved", label: "Saved" },
                ]}
                value={filter}
              />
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
            divider={index > 0}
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
    </FlatScreen>
  )
}

/** One flat trip row: mall, runner and when, total over its status. */
function TripListRow({
  trip,
  currency,
  divider,
  onPress,
}: {
  trip: TripRow
  currency: string
  divider: boolean
  onPress: () => void
}) {
  const pill = tripStatusPill(trip, currency)
  return (
    <FlatRow
      accessibilityLabel={`${trip.mall.name}, ${trip.shopper.name}, ${trip.itemCount} item${trip.itemCount === 1 ? "" : "s"}, ${pill.label}`}
      chevron={false}
      divider={divider}
      end={
        <FlatRowEnd
          amount={formatShoppingMoney(tripSpendMinor(trip), currency)}
        >
          <StatusPill label={pill.label} tone={pill.tone} />
        </FlatRowEnd>
      }
      lead={<FlatLead icon="Receipt" />}
      onPress={onPress}
      sub={`${trip.shopper.name} · ${formatTripWhen(trip.startedAt)}${trip.missingPriceLineCount ? ` · ${trip.missingPriceLineCount} without price` : ""}`}
      testID={`shopping-trip-row-${trip.id}`}
      title={trip.mall.name}
    />
  )
}
