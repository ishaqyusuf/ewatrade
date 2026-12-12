import {
  FLAT_GUTTER,
  FlatDivider,
  FlatEmpty,
  useFlatColors,
} from "@/components/mobile/shopping/flat"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { useAuthContext } from "@/hooks/use-auth"
import { useTRPCClient } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { useInfiniteQuery } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { type ReactNode, useEffect, useMemo, useState } from "react"
import {
  ActivityIndicator,
  FlatList,
  Text as NativeText,
  ScrollView,
  View,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { addToCart, cartKey } from "./online-cart-store"
import { shopMoney } from "./shopper-format"
import { CatalogPhoto } from "./shopper-parts"
import { shopHref } from "./use-shopper"

export type ShopCatalog = RouterOutputs["shop"]["online"]["catalog"]
export type CatalogItem = ShopCatalog["items"][number]
export type CatalogOption = CatalogItem["options"][number]

/**
 * Items the shopper has seen, so the product screen opens at once. In memory
 * only: a product link with nothing remembered goes back to the catalog.
 */
const seen = new Map<string, CatalogItem>()
export function rememberCatalogItems(
  businessId: string,
  items: readonly CatalogItem[],
) {
  for (const item of items) seen.set(`${businessId}:${item.id}`, item)
}
export function readCatalogItem(businessId: string, itemId: string) {
  return seen.get(`${businessId}:${itemId}`) ?? null
}

/** First option that can be bought now (the + button adds it). */
export function buyableOption(item: CatalogItem) {
  if (item.unavailable) return null
  return (
    item.options.find(
      (option) =>
        option.availability !== "OUT_OF_STOCK" &&
        typeof option.priceMinor === "number",
    ) ?? null
  )
}

export function itemPrice(item: CatalogItem) {
  const prices = item.options
    .map((option) => option.priceMinor)
    .filter((price): price is number => typeof price === "number")
  return prices.length ? Math.min(...prices) : null
}

export function stockLine(option: CatalogOption | null) {
  if (!option) return "Out of stock"
  if (option.availability === "MADE_TO_ORDER") return "Made to order"
  if (option.stock === "in_stock") return "In stock"
  if (option.stock === "low_stock") return "Few left"
  if (option.stock === "out_of_stock") return "Out of stock"
  return null
}

/** Adds one of an option to the cart; text for the notice, or null when full. */
export function addOptionToCart(
  userId: string,
  businessId: string,
  item: CatalogItem,
  option: CatalogOption,
  quantity = 1,
) {
  if (typeof option.priceMinor !== "number") return null
  const ok = addToCart(
    cartKey(userId, businessId),
    {
      itemId: item.id,
      offeringId: option.id,
      name: item.name,
      optionName: item.options.length > 1 ? option.name : null,
      priceMinor: option.priceMinor,
      photoUrl: option.photoUrl ?? item.photoUrl ?? null,
    },
    quantity,
  )
  return ok
    ? `Added ${item.name}`
    : "Your cart is full. Check out, then order the rest."
}

export function useShopCatalog(
  businessId: string,
  input: { category?: string; q?: string },
  enabled = true,
) {
  const client = useTRPCClient()
  const query = useInfiniteQuery({
    queryKey: [
      "shop-online-catalog",
      businessId,
      input.category ?? "",
      input.q ?? "",
    ],
    queryFn: ({ pageParam, signal }) =>
      client.shop.online.catalog.query(
        {
          businessId,
          ...(input.category ? { category: input.category } : {}),
          ...(input.q ? { q: input.q } : {}),
          ...(pageParam ? { after: pageParam } : {}),
        },
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor ?? null,
    enabled,
    retry: false,
    staleTime: 60_000,
  })
  const items = useMemo(
    () => query.data?.pages.flatMap((page) => page.items) ?? [],
    [query.data],
  )
  useEffect(() => rememberCatalogItems(businessId, items), [businessId, items])
  return { query, items, first: query.data?.pages[0] ?? null }
}

/** Order online (Workshop 01): category chips over plain product rows. */
export function ShopOnlineBody({
  businessId,
  currencyCode,
  footer,
  onAdded,
}: {
  businessId: string
  currencyCode: string
  footer?: ReactNode
  onAdded: (text: string) => void
}) {
  const router = useRouter()
  const auth = useAuthContext()
  const insets = useSafeAreaInsets()
  const colors = useFlatColors()
  const [category, setCategory] = useState<string | undefined>()
  const { query, items, first } = useShopCatalog(businessId, { category })
  const categories = first?.categories ?? []
  const currency = first?.business.currencyCode ?? currencyCode

  const add = (item: CatalogItem) => {
    const option = buyableOption(item)
    const userId = auth.profile?.id
    if (!option || !userId) return
    if (item.options.length > 1) {
      router.push(`${shopHref(businessId)}/product/${item.id}` as never)
      return
    }
    const text = addOptionToCart(userId, businessId, item, option)
    if (text) onAdded(text)
  }

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        ListEmptyComponent={
          query.isPending ? (
            <ActivityIndicator
              color={colors.mutedForeground}
              style={{ marginTop: 48 }}
            />
          ) : query.isError ? (
            <FlatEmpty
              actionLabel="Try again"
              icon="WifiOff"
              message={query.error.message}
              onAction={() => void query.refetch()}
              title="The catalog didn’t load"
            />
          ) : (
            <FlatEmpty
              icon="Package"
              message="Nothing to order online here yet."
              title="No products"
            />
          )
        }
        ListFooterComponent={
          <View>
            {query.isFetchingNextPage ? (
              <ActivityIndicator
                color={colors.mutedForeground}
                style={{ marginVertical: 18 }}
              />
            ) : null}
            {footer}
          </View>
        }
        ListHeaderComponent={
          categories.length ? (
            <CategoryChips
              categories={categories}
              onChange={setCategory}
              value={category}
            />
          ) : null
        }
        contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}
        data={items}
        keyExtractor={(item) => item.id}
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetchingNextPage)
            void query.fetchNextPage()
        }}
        onEndReachedThreshold={0.5}
        renderItem={({ item, index }) => (
          <ProductRow
            currencyCode={currency}
            divider={index > 0}
            item={item}
            onAdd={() => add(item)}
            onOpen={() =>
              router.push(`${shopHref(businessId)}/product/${item.id}` as never)
            }
          />
        )}
      />
      <View
        pointerEvents="box-none"
        style={{ bottom: insets.bottom + 20, left: 20, position: "absolute" }}
      >
        <Pressable
          accessibilityLabel="Search the catalog"
          accessibilityRole="button"
          className="rounded-full"
          haptic
          onPress={() => router.push(`${shopHref(businessId)}/search` as never)}
          testID="shop-search-fab"
        >
          <View
            style={{
              alignItems: "center",
              backgroundColor: colors.foreground,
              borderRadius: 28,
              height: 56,
              justifyContent: "center",
              width: 56,
            }}
          >
            <Icon
              className="size-[22px]"
              color={colors.surface}
              name="Search"
            />
          </View>
        </Pressable>
      </View>
    </View>
  )
}

function CategoryChips({
  categories,
  value,
  onChange,
}: {
  categories: ShopCatalog["categories"]
  value: string | undefined
  onChange: (next: string | undefined) => void
}) {
  const chips = [{ id: undefined, name: "All" }, ...categories]
  return (
    <ScrollView
      contentContainerStyle={{
        gap: 8,
        paddingBottom: 10,
        paddingHorizontal: FLAT_GUTTER,
        paddingTop: 12,
      }}
      horizontal
      showsHorizontalScrollIndicator={false}
    >
      {chips.map((chip) => {
        const on = chip.id === value
        return (
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            // The border stays the same width when picked (Android chip bug).
            className={`min-h-9 justify-center rounded-full border px-3.5 ${
              on ? "border-foreground bg-foreground" : "border-border"
            }`}
            haptic="selection"
            key={chip.id ?? "all"}
            onPress={() => onChange(chip.id)}
          >
            <Text
              className={`text-[14px] font-bold ${on ? "text-background" : "text-foreground"}`}
            >
              {chip.name}
            </Text>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}

export function ProductRow({
  item,
  currencyCode,
  divider,
  onOpen,
  onAdd,
}: {
  item: CatalogItem
  currencyCode: string
  divider: boolean
  onOpen: () => void
  onAdd: () => void
}) {
  const colors = useFlatColors()
  const option = buyableOption(item)
  const price = itemPrice(item)
  const stock = stockLine(option)
  return (
    <View>
      {divider ? <FlatDivider inset={FLAT_GUTTER + 56 + 12} /> : null}
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: 8,
          opacity: option ? 1 : 0.55,
          paddingRight: FLAT_GUTTER - 6,
        }}
      >
        <Pressable
          accessibilityLabel={item.name}
          accessibilityRole="button"
          className="flex-1"
          haptic
          onPress={onOpen}
          rippleColor="foreground"
        >
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              gap: 12,
              minHeight: 76,
              paddingLeft: FLAT_GUTTER,
              paddingVertical: 10,
            }}
          >
            <CatalogPhoto path={item.photoUrl} size={56} />
            <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
              <Text
                className="text-[16px] font-bold [-rn-line-height:21] text-foreground"
                numberOfLines={2}
              >
                {item.name}
              </Text>
              <NativeText
                numberOfLines={1}
                style={{ color: colors.mutedForeground, fontSize: 14 }}
              >
                <NativeText
                  style={{
                    color: colors.foreground,
                    fontVariant: ["tabular-nums"],
                    fontWeight: "800",
                  }}
                >
                  {price === null
                    ? "Ask the shop"
                    : shopMoney(price, currencyCode)}
                </NativeText>
                {stock ? ` · ${stock}` : ""}
              </NativeText>
            </View>
          </View>
        </Pressable>
        {option ? (
          <Pressable
            accessibilityLabel={`Add ${item.name}`}
            accessibilityRole="button"
            haptic
            hitSlop={6}
            noRipple
            onPress={onAdd}
            testID={`shop-add-${item.id}`}
          >
            <View
              style={{
                alignItems: "center",
                backgroundColor: colors.muted,
                borderRadius: 18,
                height: 36,
                justifyContent: "center",
                width: 36,
              }}
            >
              <Icon
                className="size-[18px]"
                color={colors.foreground}
                name="Plus"
              />
            </View>
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}
