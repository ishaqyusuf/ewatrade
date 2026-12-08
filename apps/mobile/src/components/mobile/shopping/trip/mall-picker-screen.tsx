import { BottomSearchFooter } from "@/components/mobile/bottom-search-footer"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useTRPC } from "@/trpc/client"
import { useQuery } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useEffect, useMemo, useState } from "react"
import {
  FlatLead,
  FlatRow,
  FlatRows,
  FlatSection,
  useFlatColors,
} from "../flat"
import { describePriceAge } from "./cart-model"
import { shoppingCartHref } from "./shopping-home-screen"
import { ShoppingScreen } from "./shopping-screen"
import {
  addLocalMall,
  rememberMalls,
  startLocalTrip,
  useShoppingScopeState,
} from "./trip-store"
import type { LocalMall } from "./trip-sync"
import { useShoppingAccess } from "./use-shopping-sync"

function visited(mall: LocalMall, now: number) {
  if (!mall.serverMallId) return "New · saved on this phone"
  if (!mall.lastVisitedAt) return "Not visited yet"
  return `Visited ${describePriceAge(mall.lastVisitedAt, now).label}`
}

/**
 * Workshop shopping-trip 01 "Pick a mall" (full screen, it types): recent
 * malls first, search, and add a new one by name. Works offline from the
 * malls this phone has seen; a new mall is saved here first.
 */
export function MallPickerScreen() {
  const router = useRouter()
  const trpc = useTRPC()
  const colors = useFlatColors()
  const { scopeKey, access } = useShoppingAccess()
  const scope = useShoppingScopeState(scopeKey)
  const [search, setSearch] = useState("")
  const [footerHeight, setFooterHeight] = useState(0)
  const query = search.trim()
  const remote = useQuery(
    trpc.shopping.malls.list.queryOptions(
      query ? { query, limit: 50 } : { limit: 100 },
      { enabled: Boolean(access?.canRecord), retry: false },
    ),
  )
  useEffect(() => {
    if (remote.data && scopeKey) rememberMalls(scopeKey, remote.data)
  }, [remote.data, scopeKey])

  const now = Date.now()
  const malls = useMemo(() => {
    const needle = query.toLowerCase()
    return scope.malls
      .filter((mall) => !needle || mall.name.toLowerCase().includes(needle))
      .sort((a, b) =>
        (b.lastVisitedAt ?? "").localeCompare(a.lastVisitedAt ?? ""),
      )
  }, [scope.malls, query])
  const exact = malls.some(
    (mall) => mall.name.toLowerCase() === query.toLowerCase(),
  )

  const pick = (mall: LocalMall) => {
    if (!scopeKey) return
    const trip = startLocalTrip(scopeKey, mall, access?.currencyCode ?? "NGN")
    router.replace(shoppingCartHref(trip.localTripId) as never)
  }
  const addNew = () => {
    if (!scopeKey || !query) return
    pick(addLocalMall(scopeKey, query))
  }
  const close = () =>
    router.canGoBack() ? router.back() : router.replace("/shopping" as never)

  return (
    <View style={{ backgroundColor: colors.surface, flex: 1 }}>
      <ShoppingScreen
        closeLabel="Close mall picker"
        flush
        kind="close"
        onClose={close}
        testID="shopping-mall-picker"
        title="Pick a mall"
      >
        {malls.length ? (
          <>
            <FlatSection first title={query ? "Matches" : "Recent malls"} />
            <FlatRows>
              {malls.map((mall) => (
                <FlatRow
                  key={mall.localMallId}
                  lead={<FlatLead icon="Store" />}
                  onPress={() => pick(mall)}
                  sub={visited(mall, now)}
                  testID={`shopping-mall-${mall.name}`}
                  title={mall.name}
                />
              ))}
            </FlatRows>
          </>
        ) : (
          <Text className="px-[18px] pt-4 text-[15px] [-rn-line-height:22] text-muted-foreground">
            {query
              ? `No mall called “${query}” yet.`
              : remote.isPending
                ? "Loading malls…"
                : "Type the mall's name below to add it."}
          </Text>
        )}
        {query && !exact ? (
          <>
            <View style={{ height: 16 }} />
            <FlatRow
              lead={<FlatLead icon="Plus" tone="gold" />}
              onPress={addNew}
              sub="New mall · saved on this phone first"
              testID="shopping-add-mall"
              title={`Add “${query}” as a new mall`}
            />
          </>
        ) : null}
        <View style={{ height: footerHeight }} />
      </ShoppingScreen>
      <BottomSearchFooter
        accessibilityLabel="Search or add a mall"
        alwaysShowSearch
        label="Search or add a mall"
        localSearch
        maxLength={120}
        onChangeText={setSearch}
        onHeightChange={setFooterHeight}
        placeholder="Search or add a mall"
        testID="shopping-mall-search"
        totalCount={malls.length}
        value={search}
      />
    </View>
  )
}
