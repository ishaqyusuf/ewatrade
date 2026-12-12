import { ActionButton } from "@/components/mobile/action-button"
import {
  FLAT_GUTTER,
  FlatEmpty,
  FlatIconButton,
  FlatRow,
  FlatRows,
  FlatTabs,
  FlatWaiting,
  useFlatColors,
} from "@/components/mobile/shopping/flat"
import {
  UndoBar,
  type UndoNotice,
} from "@/components/mobile/shopping/trip/cart-parts"
import { Icon, type IconKeys } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { useAuthContext } from "@/hooks/use-auth"
import { setLastMobileShell } from "@/lib/customer-shell-preference"
import { useTRPC } from "@/trpc/client"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Redirect,
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { ScrollView, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { cartCount, useCartLines } from "./online-cart-store"
import { useShopperOrderStore } from "./order-store"
import { ShopOnlineBody } from "./shop-online-body"
import { ShopOrdersBody, useCreateShopOrder } from "./shop-orders-body"
import { ShopLogo, ShopperSheet } from "./shopper-parts"
import { type FollowedShop, shopHref, useFollowedShop } from "./use-shopper"

type Tab = "store" | "online"

/** Is this shopper still a guest on this phone (no sign-in yet)? */
export function useShopperIsGuest() {
  const trpc = useTRPC()
  const status = useQuery(
    trpc.shopping.secure.status.queryOptions(undefined, {
      retry: false,
      staleTime: 60_000,
    }),
  )
  return status.data ? status.data.guest && !status.data.secured : false
}

/**
 * Shop home (Workshop shopper-app 01, group 2): the shop's header and
 * switcher, In store / Order online tabs (In store first when both are on),
 * "not available yet" when neither, and the guest's "Keep your shops" row.
 */
export function ShopHomeScreen({ shopId }: { shopId: string }) {
  const router = useRouter()
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const auth = useAuthContext()
  const colors = useFlatColors()
  const insets = useSafeAreaInsets()
  const params = useLocalSearchParams<{ added?: string; tab?: string }>()
  const { follows, entry } = useFollowedShop(shopId)
  const guest = useShopperIsGuest()
  const userId = auth.profile?.id ?? null
  const cart = useCartLines(userId, shopId)
  const [switcher, setSwitcher] = useState(false)
  // A link that opens another screen on top must not leave the sheet up.
  useFocusEffect(useCallback(() => () => setSwitcher(false), []))
  const [tab, setTab] = useState<Tab>(
    params.tab === "online" ? "online" : "store",
  )
  const [notice, setNotice] = useState<UndoNotice | null>(null)
  const createOrder = useCreateShopOrder(
    shopId,
    entry?.business.currencyCode ?? "NGN",
  )
  const openFollow = useMutation(trpc.shop.follows.open.mutationOptions())
  const markedOpen = useRef(false)

  // Opening a shop makes it the one the app opens on next start.
  useEffect(() => {
    if (!entry || markedOpen.current) return
    markedOpen.current = true
    if (follows.data?.lastOpened === shopId) return
    openFollow.mutate(
      { businessId: shopId },
      {
        onSuccess: () =>
          void queryClient.invalidateQueries({
            queryKey: trpc.shop.follows.list.queryKey(),
          }),
      },
    )
  }, [entry, follows.data?.lastOpened, openFollow, queryClient, shopId, trpc])

  useEffect(() => {
    if (params.added === "1" && entry)
      setNotice({
        id: Date.now(),
        text: `${entry.business.name} added to your shops`,
        undo: null,
      })
  }, [entry, params.added])

  const dismissNotice = useCallback(() => setNotice(null), [])

  if (!auth.isAuthenticated)
    return <Redirect href={"/shop/continue" as never} />
  if (follows.isPending) return <FlatWaiting />
  if (!entry) return <Redirect href={"/shop" as never} />

  const shop = entry.shop
  const inStore = Boolean(entry.available && shop?.experiences.inStore)
  const online = Boolean(entry.available && shop?.experiences.online)
  const shown: Tab | null =
    inStore && online ? tab : inStore ? "store" : online ? "online" : null
  const business = entry.business
  const ownsBusiness = auth.accessProfile?.hasBusinessAccess === true

  return (
    <View
      style={{
        backgroundColor: colors.surface,
        flex: 1,
        paddingTop: insets.top + 6,
      }}
      testID="shop-home"
    >
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: 4,
          paddingBottom: 6,
          paddingLeft: ownsBusiness ? 4 : 14,
          paddingRight: 8,
        }}
      >
        {ownsBusiness ? (
          <FlatIconButton
            icon="ChevronLeft"
            label={`Back to ${auth.profile?.businessName ?? "your business"}`}
            onPress={() => {
              void setLastMobileShell("business")
              if (router.canGoBack()) router.back()
              else router.replace("/" as never)
            }}
          />
        ) : null}
        <Pressable
          accessibilityHint="Opens your shops"
          accessibilityLabel={`Switch shop, now ${business.name}`}
          accessibilityRole="button"
          className="min-h-12 flex-1 flex-row items-center gap-2.5 rounded-xl"
          haptic
          noRipple
          onPress={() => setSwitcher(true)}
          testID="shop-switcher"
        >
          <ShopLogo logoPath={business.logoPath} name={business.name} />
          <View style={{ flexShrink: 1, minWidth: 0 }}>
            <Text
              accessibilityRole="header"
              className="text-[18px] font-extrabold tracking-[-0.36px] [-rn-line-height:23] text-foreground"
              numberOfLines={1}
            >
              {business.name}
            </Text>
            <Text
              className="text-[14px] [-rn-line-height:20] text-muted-foreground"
              numberOfLines={1}
            >
              {guest ? "Guest" : experienceSummary(inStore, online)}
            </Text>
          </View>
          <Icon
            className="size-[18px]"
            color={colors.mutedForeground}
            name="ChevronDown"
          />
        </Pressable>
        {online ? (
          <FlatIconButton
            badge={cartCount(cart) || undefined}
            icon="ShoppingCart"
            label="Cart"
            onPress={() => router.push(`${shopHref(shopId)}/cart` as never)}
            testID="shop-cart"
          />
        ) : null}
        <FlatIconButton
          icon={guest ? "ShieldCheck" : "User"}
          label={guest ? "Keep your shops" : "Your shops"}
          onPress={() =>
            router.push((guest ? "/shop/secure" : "/shop/shops") as never)
          }
        />
      </View>
      {inStore && online ? (
        <FlatTabs
          onChange={setTab}
          tabs={[
            { icon: "BarcodeScan", key: "store", label: "In store" },
            { icon: "Truck", key: "online", label: "Order online" },
          ]}
          value={tab}
        />
      ) : null}
      {shown === "online" ? (
        <ShopOnlineBody
          businessId={shopId}
          currencyCode={business.currencyCode}
          footer={guest ? <GuestRow /> : null}
          onAdded={(text) => setNotice({ id: Date.now(), text, undo: null })}
        />
      ) : (
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            paddingBottom: insets.bottom + 96,
          }}
        >
          {shown === "store" ? (
            <ShopOrdersBody
              businessId={shopId}
              currencyCode={business.currencyCode}
              onCreate={createOrder}
            />
          ) : (
            <NotAvailable
              name={business.name}
              onScan={() => router.push("/shop/scan" as never)}
              shop={entry}
            />
          )}
          {guest && shown ? <GuestRow /> : null}
        </ScrollView>
      )}
      {shown === "store" ? (
        <CreateFab
          bottom={insets.bottom}
          businessId={shopId}
          onPress={createOrder}
        />
      ) : null}
      <UndoBar
        bottom={insets.bottom + 12}
        notice={notice}
        onDone={dismissNotice}
      />
      <ShopSwitcherSheet
        currentId={shopId}
        onClose={() => setSwitcher(false)}
        open={switcher}
        shops={follows.data?.shops ?? []}
      />
    </View>
  )
}

function experienceSummary(inStore: boolean, online: boolean) {
  if (inStore && online) return "In store · Order online"
  if (inStore) return "In store"
  if (online) return "Order online"
  return "Not open in the app yet"
}

/** "You're shopping as a guest. Keep your shops on any phone". */
export function GuestRow() {
  const router = useRouter()
  return (
    <View style={{ marginTop: 18 }}>
      <FlatRows>
        <FlatRow
          chevron
          lead={<RowIcon icon="ShieldCheck" tone="gold" />}
          onPress={() => router.push("/shop/secure" as never)}
          sub="Keep your shops on any phone"
          testID="shop-guest-row"
          title="You’re shopping as a guest"
        />
      </FlatRows>
    </View>
  )
}

export function RowIcon({
  icon,
  tone = "default",
}: {
  icon: IconKeys
  tone?: "default" | "gold" | "muted"
}) {
  const colors = useFlatColors()
  return (
    <View
      style={{
        alignItems: "center",
        height: 40,
        justifyContent: "center",
        width: 40,
      }}
    >
      <Icon
        className="size-[22px]"
        color={
          tone === "gold"
            ? colors.goldIcon
            : tone === "muted"
              ? colors.mutedForeground
              : colors.foreground
        }
        name={icon}
      />
    </View>
  )
}

function CreateFab({
  bottom,
  businessId,
  onPress,
}: {
  bottom: number
  businessId: string
  onPress: () => void
}) {
  const colors = useFlatColors()
  const auth = useAuthContext()
  const hasOrders = useHasOrders(auth.profile?.id ?? null, businessId)
  if (!hasOrders) return null
  return (
    <View
      pointerEvents="box-none"
      style={{ bottom: bottom + 20, position: "absolute", right: 20 }}
    >
      <Pressable
        accessibilityLabel="Create order"
        accessibilityRole="button"
        className="rounded-full"
        haptic
        onPress={onPress}
        testID="shop-create-fab"
      >
        <View
          style={{
            alignItems: "center",
            backgroundColor: colors.gold,
            borderRadius: 28,
            height: 56,
            justifyContent: "center",
            width: 56,
          }}
        >
          <Icon
            className="size-[24px]"
            color={colors.goldForeground}
            name="Plus"
          />
        </View>
      </Pressable>
    </View>
  )
}

function useHasOrders(userId: string | null, businessId: string) {
  return useShopperOrderStore((store) =>
    userId
      ? Object.values(store.byUser[userId] ?? {}).some(
          (order) => order.businessId === businessId,
        )
      : false,
  )
}

function NotAvailable({
  name,
  shop,
  onScan,
}: {
  name: string
  shop: FollowedShop
  onScan: () => void
}) {
  return (
    <View style={{ gap: 18, paddingTop: 40 }}>
      <View style={{ alignItems: "center", gap: 12, paddingHorizontal: 28 }}>
        <ShopLogo logoPath={shop.business.logoPath} name={name} size={72} />
        <Text className="text-center text-[20px] font-extrabold [-rn-line-height:26] text-foreground">
          {`${name} isn’t taking orders in the app yet`}
        </Text>
        <Text className="text-center text-[16px] [-rn-line-height:22] text-muted-foreground">
          We’ll keep it in your shops. When it opens here, you’ll see it first.
        </Text>
      </View>
      <View style={{ paddingHorizontal: FLAT_GUTTER }}>
        <ActionButton icon="QrCodeScan" onPress={onScan} variant="outline">
          Scan another shop’s code
        </ActionButton>
      </View>
    </View>
  )
}

/** "Your shops": switch shop, scan another, or back to the business. */
function ShopSwitcherSheet({
  open,
  onClose,
  shops,
  currentId,
}: {
  open: boolean
  onClose: () => void
  shops: FollowedShop[]
  currentId: string
}) {
  const router = useRouter()
  const auth = useAuthContext()
  const colors = useFlatColors()
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const openFollow = useMutation(trpc.shop.follows.open.mutationOptions())
  const businessName = auth.profile?.businessName
  return (
    <ShopperSheet onClose={onClose} open={open} title="Your shops">
      {(choose) => (
        <View>
          <FlatRows>
            {shops.map((item) => {
              const current = item.business.id === currentId
              return (
                <FlatRow
                  accessibilityLabel={
                    current ? `${item.business.name}, current shop` : undefined
                  }
                  end={
                    current ? (
                      <Icon
                        className="size-[20px]"
                        color={colors.goldIcon}
                        name="Check"
                      />
                    ) : undefined
                  }
                  key={item.business.id}
                  lead={
                    <ShopLogo
                      logoPath={item.business.logoPath}
                      name={item.business.name}
                    />
                  }
                  onPress={() =>
                    choose(() => {
                      if (current) return
                      openFollow.mutate(
                        { businessId: item.business.id },
                        {
                          onSettled: () =>
                            void queryClient.invalidateQueries({
                              queryKey: trpc.shop.follows.list.queryKey(),
                            }),
                        },
                      )
                      router.replace(shopHref(item.business.id) as never)
                    })
                  }
                  sub={
                    item.shop
                      ? experienceSummary(
                          item.shop.experiences.inStore,
                          Boolean(item.shop.experiences.online),
                        )
                      : "Not open in the app yet"
                  }
                  title={item.business.name}
                />
              )
            })}
          </FlatRows>
          <View style={{ height: 10 }} />
          <FlatRows>
            <FlatRow
              lead={<RowIcon icon="QrCodeScan" tone="gold" />}
              onPress={() => choose(() => router.push("/shop/scan" as never))}
              title="Scan another shop’s code"
            />
            {auth.accessProfile?.hasBusinessAccess ? (
              <FlatRow
                lead={<RowIcon icon="Store" />}
                onPress={() =>
                  choose(() => {
                    void setLastMobileShell("business")
                    router.replace("/" as never)
                  })
                }
                sub="Your business"
                title={businessName ?? "Your business"}
              />
            ) : null}
          </FlatRows>
        </View>
      )}
    </ShopperSheet>
  )
}
