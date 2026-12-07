import { ActionButton } from "@/components/mobile/action-button"
import { HeroCard } from "@/components/mobile/green-till/hero-card"
import {
  ListCard,
  RecordRow,
  SectionHeader,
  StatusPill,
  ToggleRow,
} from "@/components/mobile/green-till/kit"
import { ListCreateFab } from "@/components/mobile/list-create-fab"
import { ShoppingSecureReminderSheet } from "@/components/mobile/shopping/shopping-secure-reminder-sheet"
import { ShoppingSignOutButton } from "@/components/mobile/shopping/shopping-sign-out"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColors } from "@/hooks/use-color"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { useIsFocused } from "@react-navigation/native"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useFocusEffect, useRouter } from "expo-router"
import { useCallback, useEffect, useState } from "react"
import {
  formatShoppingMinor,
  missingPriceText,
  summarizeCart,
} from "./cart-model"
import { ShoppingScreen } from "./shopping-screen"
import {
  openLocalTrips,
  reconcileTripStatuses,
  resumeServerTrips,
  useShoppingScopeState,
} from "./trip-store"
import { pendingCount } from "./trip-sync"
import {
  useServerTripLines,
  useShoppingAccess,
  useShoppingSyncStatus,
} from "./use-shopping-sync"

type TripRow = RouterOutputs["shopping"]["trips"]["list"]["trips"][number]

export function shoppingCartHref(localTripId: string) {
  return `/shopping/cart/${encodeURIComponent(localTripId)}` as const
}

function tripStatus(trip: TripRow, currencyCode: string) {
  if (trip.status === "AWAITING_RECEIPT")
    return <StatusPill label="Needs receipt" tone="warn" />
  if (trip.status === "OPEN") return <StatusPill label="Shopping" tone="info" />
  if (trip.status === "CANCELLED")
    return <StatusPill label="Cancelled" tone="muted" />
  return trip.differenceMinor ? (
    <StatusPill
      label={`${formatShoppingMinor(Math.abs(trip.differenceMinor), currencyCode)} off`}
      tone="warn"
    />
  ) : (
    <StatusPill label="Saved" tone="ok" />
  )
}

function when(value: Date | string) {
  const date = new Date(value)
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" })
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/)
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "S"
}

/**
 * Workshop shopping-trip 01 "Trips home": the open trip to resume (or an
 * empty start), then past trips. The same screen serves the owner, who also
 * sees every runner's trips and can switch Shopping on.
 */
export function ShoppingHomeScreen() {
  const router = useRouter()
  const trpc = useTRPC()
  const colors = useColors()
  const queryClient = useQueryClient()
  const { scopeKey, userId, access, ready, error, refetch } =
    useShoppingAccess()
  const scope = useShoppingScopeState(scopeKey)
  const syncStatus = useShoppingSyncStatus((state) => state.status)
  const canRecord = Boolean(access?.canRecord)
  const trips = useQuery(
    trpc.shopping.trips.list.queryOptions(
      { limit: 30 },
      { enabled: canRecord, retry: 1 },
    ),
  )
  const setEnabled = useMutation(
    trpc.shopping.settings.setEnabled.mutationOptions({
      onSuccess: () =>
        void queryClient.invalidateQueries({
          queryKey: trpc.shopping.pathKey(),
        }),
    }),
  )
  useFocusEffect(
    useCallback(() => {
      if (canRecord) void trips.refetch()
    }, [canRecord, trips.refetch]),
  )
  // Trips finished on the server (receipt entered) leave this phone's list.
  const tripRows = trips.data?.trips
  // A trip just ended on this phone: a guest gets the "keep access" reminder
  // once they're back here (the sheet stays quiet for secured shoppers).
  const [remind, setRemind] = useState(false)
  const focused = useIsFocused()
  useEffect(() => {
    if (!tripRows || !scopeKey) return
    // A trip this runner left open on another phone is resumed here.
    if (userId) resumeServerTrips(scopeKey, userId, tripRows)
    const closed = reconcileTripStatuses(scopeKey, tripRows)
    if (closed > 0) setRemind(true)
  }, [tripRows, scopeKey, userId])
  const endReminder = useCallback(() => setRemind(false), [])
  const open = scopeKey ? (openLocalTrips(scope)[0] ?? null) : null
  // Its lines, for the total below (a resumed trip starts with none here).
  useServerTripLines(scopeKey, open?.localTripId ?? null)

  const close = () =>
    router.canGoBack() ? router.back() : router.replace("/" as never)
  const businessName = access?.businessName ?? "Shopping"
  const currencyCode = access?.currencyCode ?? "NGN"
  const header = (
    <View className="flex-row items-center gap-3">
      {router.canGoBack() ? (
        <View className="rounded-full bg-card shadow-sm">
          <Pressable
            accessibilityLabel="Close Shopping"
            accessibilityRole="button"
            className="size-11 items-center justify-center rounded-full"
            haptic
            onPress={close}
          >
            <Icon
              className="size-[20px]"
              color={colors.foreground}
              name="ChevronLeft"
            />
          </Pressable>
        </View>
      ) : (
        <View className="size-11 items-center justify-center rounded-full bg-primary">
          <Text className="text-sm font-extrabold text-primary-foreground">
            {initials(businessName)}
          </Text>
        </View>
      )}
      <View className="min-w-0 flex-1">
        <Text
          accessibilityRole="header"
          className="text-xl font-extrabold tracking-tight [-rn-line-height:26] text-foreground"
        >
          Shopping
        </Text>
        <Text
          className="text-sm [-rn-line-height:20] text-muted-foreground"
          numberOfLines={1}
        >
          {businessName}
        </Text>
      </View>
      {/* Nothing to go back to: this is a Shopping runner's only screen, so
          it carries their sign-out. */}
      {router.canGoBack() ? null : (
        <ShoppingSignOutButton
          businessName={businessName}
          waiting={pendingCount(scope)}
        />
      )}
    </View>
  )

  if (!ready)
    return (
      <ShoppingScreen
        closeLabel="Close Shopping"
        header={header}
        onClose={close}
        title="Shopping"
      >
        <StatusBanner message="Loading Shopping…" tone="muted" />
      </ShoppingScreen>
    )

  if (!access)
    return (
      <ShoppingScreen
        closeLabel="Close Shopping"
        header={header}
        onClose={close}
        title="Shopping"
      >
        <StatusBanner
          message={error ?? "Shopping could not load. Check your connection."}
          title="Shopping isn't available"
          tone="warning"
        />
        <ActionButton
          icon="RefreshCw"
          onPress={() => void refetch()}
          variant="outline"
        >
          Try again
        </ActionButton>
      </ShoppingScreen>
    )

  if (!access.enabled || !access.canRecord)
    return (
      <ShoppingScreen
        closeLabel="Close Shopping"
        header={header}
        onClose={close}
        title="Shopping"
      >
        {access.canManage ? (
          <View className="rounded-[20px] bg-card px-3.5 shadow-sm">
            <ToggleRow
              disabled={setEnabled.isPending}
              icon={{ name: "Store", tint: "sky" }}
              onValueChange={(enabled) => setEnabled.mutate({ enabled })}
              sub="Let your runner record mall trips, items and prices."
              title="Shopping trips"
              value={access.enabled}
            />
          </View>
        ) : (
          <StatusBanner
            message={
              access.enabled
                ? "Ask the business owner to give you Shopping access."
                : "Shopping isn't switched on for this business yet. Ask the owner."
            }
            title="Shopping is off"
            tone="muted"
          />
        )}
        {setEnabled.error ? (
          <StatusBanner message={setEnabled.error.message} tone="destructive" />
        ) : null}
      </ShoppingScreen>
    )

  const summary = open ? summarizeCart(open.lines) : null
  const waiting = open ? pendingCount(scope, open.localTripId) : 0
  const past = (trips.data?.trips ?? []).filter(
    (trip) => !(open?.serverTripId && trip.id === open.serverTripId),
  )
  const startTrip = () => router.push("/shopping/mall" as never)
  const openTrip = (trip: TripRow) => {
    const local = openLocalTrips(scope).find(
      (item) => item.serverTripId === trip.id,
    )
    // Still open on this phone: back to its cart.
    if (local && trip.status === "OPEN")
      return router.push(shoppingCartHref(local.localTripId) as never)
    router.push(
      (trip.status === "AWAITING_RECEIPT"
        ? `/shopping/receipt/${encodeURIComponent(trip.id)}`
        : `/shopping/trips/${encodeURIComponent(trip.id)}`) as never,
    )
  }

  if (!open && trips.isSuccess && past.length === 0)
    return (
      <ShoppingScreen
        closeLabel="Close Shopping"
        header={header}
        onClose={close}
        title="Shopping"
      >
        <View className="flex-1 items-center justify-center gap-3 px-4 pb-16">
          <View className="size-[72px] items-center justify-center rounded-full bg-accent">
            <Icon className="size-[32px] text-foreground" name="Store" />
          </View>
          <Text className="text-xl font-extrabold text-foreground">
            No trips yet
          </Text>
          <Text className="text-center text-base [-rn-line-height:22] text-muted-foreground">
            {"Pick the mall you're in, then scan each item as you shop."}
          </Text>
          <View className="mt-2 self-stretch">
            <ActionButton
              icon="Plus"
              onPress={startTrip}
              testID="shopping-start-trip"
              tone="gold"
            >
              Start a trip
            </ActionButton>
          </View>
        </View>
      </ShoppingScreen>
    )

  return (
    <View style={{ flex: 1 }}>
      <ShoppingScreen
        closeLabel="Close Shopping"
        header={header}
        onClose={close}
        title="Shopping"
      >
        {open && summary ? (
          <HeroCard
            amount={formatShoppingMinor(
              summary.pricedTotalMinor,
              open.currencyCode,
            )}
            cta={{
              label: "Resume trip",
              onPress: () =>
                router.push(shoppingCartHref(open.localTripId) as never),
              testID: "shopping-resume-trip",
            }}
            label="Shopping now"
            pill={
              waiting
                ? {
                    label:
                      syncStatus === "offline"
                        ? `Offline · ${waiting} waiting`
                        : `${waiting} waiting`,
                    tone: syncStatus === "offline" ? "offline" : "busy",
                  }
                : { label: "Synced", tone: "synced" }
            }
            stats={[
              { label: "Items", value: String(summary.itemCount) },
              {
                label: "No price",
                value: String(summary.missingPriceLineCount),
                accent: summary.missingPriceLineCount > 0,
              },
              {
                label: "Started",
                value: new Date(open.startedAt).toLocaleTimeString("en-GB", {
                  hour: "numeric",
                  minute: "2-digit",
                }),
              },
            ]}
            sub={`${open.mallName}\n${missingPriceText(summary)}`}
          />
        ) : null}
        {open?.syncError ? (
          <StatusBanner
            message={open.syncError}
            title="This trip couldn't sync"
            tone="warning"
          />
        ) : null}
        <SectionHeader
          actionLabel={access.canManage ? "See all" : undefined}
          onAction={() => router.push("/shopping/trips" as never)}
          title="Past trips"
        />
        {trips.isError && !trips.data ? (
          <StatusBanner
            message="Past trips show when you're back online."
            tone="muted"
          />
        ) : trips.isPending ? (
          <StatusBanner message="Loading trips…" tone="muted" />
        ) : past.length ? (
          <ListCard>
            {past.map((trip) => (
              <RecordRow
                accessibilityLabel={`${trip.mall.name}, ${when(trip.startedAt)}`}
                amount={formatShoppingMinor(
                  trip.receiptTotalMinor ?? trip.pricedTotalMinor,
                  trip.currencyCode,
                )}
                avatar={{ icon: "Store", tint: "sky" }}
                key={trip.id}
                meta={`${when(trip.startedAt)} · ${trip.itemCount} items${access.canManage ? ` · ${trip.shopper.name}` : ""}`}
                onPress={() => openTrip(trip)}
                status={tripStatus(trip, trip.currencyCode)}
                title={trip.mall.name}
              />
            ))}
          </ListCard>
        ) : (
          <Text className="text-sm text-muted-foreground">
            Finished trips show here.
          </Text>
        )}
        <View style={{ height: 72 }} />
      </ShoppingScreen>
      <ListCreateFab
        accessibilityLabel="Start a trip"
        dockHidden
        onPress={startTrip}
        testID="shopping-start-trip"
        tone="gold"
      />
      <ShoppingSecureReminderSheet
        onClose={endReminder}
        open={remind && focused}
      />
    </View>
  )
}
