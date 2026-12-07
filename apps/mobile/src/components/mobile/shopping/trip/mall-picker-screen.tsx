import { BottomSearchFooter } from "@/components/mobile/bottom-search-footer"
import {
  ListCard,
  RecordRow,
  SectionHeader,
} from "@/components/mobile/green-till/kit"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColors } from "@/hooks/use-color"
import { useTRPC } from "@/trpc/client"
import { useQuery } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useEffect, useMemo, useState } from "react"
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
  const colors = useColors()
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
    <View style={{ backgroundColor: colors.background, flex: 1 }}>
      <ShoppingScreen
        closeLabel="Close mall picker"
        kind="close"
        onClose={close}
        testID="shopping-mall-picker"
        title="Pick a mall"
      >
        <Text
          accessibilityRole="header"
          className="mt-1 text-2xl font-extrabold tracking-tight [-rn-line-height:30] text-foreground"
        >
          Where are you shopping?
        </Text>
        {malls.length ? (
          <>
            <SectionHeader title={query ? "Malls" : "Recent malls"} />
            <ListCard>
              {malls.map((mall) => (
                <RecordRow
                  avatar={{ icon: "Store", tint: "sky" }}
                  key={mall.localMallId}
                  meta={visited(mall, now)}
                  onPress={() => pick(mall)}
                  testID={`shopping-mall-${mall.name}`}
                  title={mall.name}
                />
              ))}
            </ListCard>
          </>
        ) : !query ? (
          <Text className="text-base [-rn-line-height:22] text-muted-foreground">
            {remote.isPending
              ? "Loading malls…"
              : "Type the mall's name below to add it."}
          </Text>
        ) : (
          <Text className="text-base [-rn-line-height:22] text-muted-foreground">
            {`No mall called “${query}” yet.`}
          </Text>
        )}
        {query && !exact ? (
          <View className="overflow-hidden rounded-[20px] bg-card shadow-sm">
            <Pressable
              accessibilityRole="button"
              className="min-h-[62px] flex-row items-center gap-3 px-3.5 py-3"
              haptic
              onPress={addNew}
              testID="shopping-add-mall"
            >
              <View className="size-[38px] items-center justify-center rounded-full bg-gold">
                <Icon className="size-[18px] text-foreground" name="Plus" />
              </View>
              <View className="min-w-0 flex-1">
                <Text
                  className="text-base font-bold [-rn-line-height:22] text-foreground"
                  numberOfLines={2}
                >
                  {`Add “${query}”`}
                </Text>
                <Text className="text-xs [-rn-line-height:20] text-muted-foreground">
                  New mall · saved on this phone first
                </Text>
              </View>
              <Icon
                className="size-[18px] text-muted-foreground"
                name="ChevronRight"
              />
            </Pressable>
          </View>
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
