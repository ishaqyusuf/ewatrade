import { ActionButton } from "@/components/mobile/action-button"
import { StatusPill, ToggleRow } from "@/components/mobile/green-till/kit"
import { ListCreateFab } from "@/components/mobile/list-create-fab"
import { ShoppingSecureReminderSheet } from "@/components/mobile/shopping/shopping-secure-reminder-sheet"
import { ShoppingSignOutButton } from "@/components/mobile/shopping/shopping-sign-out"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { useIsFocused } from "@react-navigation/native"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useFocusEffect, useRouter } from "expo-router"
import { type ReactNode, useCallback, useEffect, useState } from "react"
import {
  FlatAvatar,
  FlatBanner,
  FlatEmpty,
  FlatHomeHeader,
  FlatIconButton,
  FlatLead,
  FlatRow,
  FlatRowEnd,
  FlatRows,
  FlatSection,
} from "../flat"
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
    <FlatHomeHeader
      lead={
        router.canGoBack() ? (
          <FlatIconButton
            icon="ChevronLeft"
            label="Close Shopping"
            onPress={close}
          />
        ) : (
          <FlatAvatar initials={initials(businessName)} />
        )
      }
      sub={businessName}
      title="Shopping"
      trailing={
        // Nothing to go back to: this is a Shopping runner's only screen, so
        // it carries their sign-out.
        router.canGoBack() ? null : (
          <ShoppingSignOutButton
            businessName={businessName}
            waiting={pendingCount(scope)}
          />
        )
      }
    />
  )

  const screen = (children: ReactNode) => (
    <ShoppingScreen
      closeLabel="Close Shopping"
      flush
      header={header}
      onClose={close}
      title="Shopping"
    >
      {children}
    </ShoppingScreen>
  )

  if (!ready)
    return screen(
      <Text className="px-[18px] pt-4 text-[15px] text-muted-foreground">
        Loading Shopping…
      </Text>,
    )

  if (!access)
    return screen(
      <View style={{ gap: 16, paddingTop: 8 }}>
        <FlatBanner icon="WifiOff" tone="warn">
          {error ?? "Shopping could not load. Check your connection."}
        </FlatBanner>
        <View style={{ paddingHorizontal: 18 }}>
          <ActionButton
            icon="RefreshCw"
            onPress={() => void refetch()}
            variant="outline"
          >
            Try again
          </ActionButton>
        </View>
      </View>,
    )

  if (!access.enabled || !access.canRecord)
    return screen(
      <View style={{ gap: 12, paddingTop: 8 }}>
        {access.canManage ? (
          <View style={{ paddingHorizontal: 18 }}>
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
          <FlatEmpty
            icon="Store"
            message={
              access.enabled
                ? "Ask the business owner to give you Shopping access."
                : "Shopping isn't switched on for this business yet. Ask the owner."
            }
            title="Shopping is off"
          />
        )}
        {setEnabled.error ? (
          <FlatBanner icon="AlertCircle" tone="danger">
            {setEnabled.error.message}
          </FlatBanner>
        ) : null}
      </View>,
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
    return screen(
      <FlatEmpty
        actionIcon="Plus"
        actionLabel="Start a trip"
        icon="ShoppingBag"
        message="Pick the mall you're in, then scan each item as you shop."
        onAction={startTrip}
        testID="shopping-start-trip"
        title="No trips yet"
      />,
    )

  const startedAt = open
    ? new Date(open.startedAt).toLocaleTimeString("en-GB", {
        hour: "numeric",
        minute: "2-digit",
      })
    : ""

  return (
    <View style={{ flex: 1 }}>
      <ShoppingScreen
        closeLabel="Close Shopping"
        flush
        header={header}
        onClose={close}
        title="Shopping"
      >
        {open && summary ? (
          <>
            <FlatSection first title="Open trip" />
            <FlatRow
              accessibilityHint="Opens the cart"
              accessibilityLabel={`Resume trip at ${open.mallName}, ${formatShoppingMinor(summary.pricedTotalMinor, open.currencyCode)}`}
              end={
                <FlatRowEnd
                  amount={formatShoppingMinor(
                    summary.pricedTotalMinor,
                    open.currencyCode,
                  )}
                >
                  {waiting ? (
                    <StatusPill
                      label={
                        syncStatus === "offline"
                          ? `Offline · ${waiting} waiting`
                          : `${waiting} waiting`
                      }
                      tone="warn"
                    />
                  ) : summary.missingPriceLineCount ? (
                    <StatusPill label={missingPriceText(summary)} tone="warn" />
                  ) : null}
                </FlatRowEnd>
              }
              lead={<FlatLead icon="Store" tone="gold" />}
              onPress={() =>
                router.push(shoppingCartHref(open.localTripId) as never)
              }
              sub={`Started ${startedAt} · ${summary.itemCount} ${summary.itemCount === 1 ? "item" : "items"}`}
              testID="shopping-resume-trip"
              title={open.mallName}
            />
          </>
        ) : null}
        {open?.syncError ? (
          <FlatBanner icon="TriangleAlert" tone="warn">
            {`This trip couldn't sync. ${open.syncError}`}
          </FlatBanner>
        ) : null}
        <FlatSection
          actionLabel={access.canManage ? "See all" : undefined}
          first={!open}
          onAction={() => router.push("/shopping/trips" as never)}
          title="Past trips"
        />
        {trips.isError && !trips.data ? (
          <Text className="px-[18px] text-[15px] text-muted-foreground">
            Past trips show when you're back online.
          </Text>
        ) : trips.isPending ? (
          <Text className="px-[18px] text-[15px] text-muted-foreground">
            Loading trips…
          </Text>
        ) : past.length ? (
          <FlatRows>
            {past.map((trip) => (
              <FlatRow
                accessibilityLabel={`${trip.mall.name}, ${when(trip.startedAt)}`}
                chevron={false}
                end={
                  <FlatRowEnd
                    amount={formatShoppingMinor(
                      trip.receiptTotalMinor ?? trip.pricedTotalMinor,
                      trip.currencyCode,
                    )}
                  >
                    {tripStatus(trip, trip.currencyCode)}
                  </FlatRowEnd>
                }
                key={trip.id}
                lead={<FlatLead icon="Receipt" />}
                onPress={() => openTrip(trip)}
                sub={`${when(trip.startedAt)} · ${trip.itemCount} item${trip.itemCount === 1 ? "" : "s"}${access.canManage ? ` · ${trip.shopper.name}` : ""}`}
                title={trip.mall.name}
              />
            ))}
          </FlatRows>
        ) : (
          <Text className="px-[18px] text-[15px] text-muted-foreground">
            Finished trips show here.
          </Text>
        )}
        <View style={{ height: 88 }} />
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
