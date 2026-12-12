import { ActionButton } from "@/components/mobile/action-button"
import { BottomSearchFooter } from "@/components/mobile/bottom-search-footer"
import {
  FLAT_GUTTER,
  FlatEmpty,
  FlatRow,
  FlatRows,
  FlatScreen,
  FlatSection,
  useFlatColors,
} from "@/components/mobile/shopping/flat"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { useAuthContext } from "@/hooks/use-auth"
import { Redirect, useRouter } from "expo-router"
import { useEffect, useState } from "react"
import { ActivityIndicator, FlatList, View } from "react-native"
import {
  type CatalogItem,
  ProductRow,
  addOptionToCart,
  buyableOption,
  readCatalogItem,
  stockLine,
  useShopCatalog,
} from "./shop-online-body"
import { shopMoney } from "./shopper-format"
import { CatalogPhoto, QuantityStepper } from "./shopper-parts"
import { shopHref, useFollowedShop } from "./use-shopper"

function backTo(router: ReturnType<typeof useRouter>, shopId: string) {
  if (router.canGoBack()) router.back()
  else router.replace(`${shopHref(shopId)}?tab=online` as never)
}

/** One product: photo, options, quantity, "Add to cart · ₦x". */
export function ShopProductScreen({
  shopId,
  itemId,
}: {
  shopId: string
  itemId: string
}) {
  const router = useRouter()
  const auth = useAuthContext()
  const colors = useFlatColors()
  const { entry } = useFollowedShop(shopId)
  const [item] = useState<CatalogItem | null>(() =>
    readCatalogItem(shopId, itemId),
  )
  const [optionId, setOptionId] = useState<string | null>(() =>
    item ? (buyableOption(item)?.id ?? null) : null,
  )
  const [quantity, setQuantity] = useState(1)
  const [message, setMessage] = useState<string | null>(null)

  if (!item)
    return <Redirect href={`${shopHref(shopId)}?tab=online` as never} />

  const currency = entry?.business.currencyCode ?? "NGN"
  const option =
    item.options.find((candidate) => candidate.id === optionId) ?? null
  const price = option?.priceMinor ?? null
  const canBuy = Boolean(
    option && buyableOption({ ...item, options: [option] }),
  )
  const userId = auth.profile?.id

  const add = () => {
    if (!option || !userId) return
    const text = addOptionToCart(userId, shopId, item, option, quantity)
    if (!text) return
    if (text.startsWith("Your cart is full")) {
      setMessage(text)
      return
    }
    backTo(router, shopId)
  }

  return (
    <FlatScreen
      footer={
        <View style={{ gap: 6 }}>
          {message ? (
            <Text className="text-center text-[14px] text-destructive">
              {message}
            </Text>
          ) : null}
          <ActionButton
            disabled={!canBuy}
            onPress={add}
            testID="shop-product-add"
            tone="gold"
          >
            {canBuy && typeof price === "number"
              ? `Add to cart · ${shopMoney(price * quantity, currency)}`
              : "Out of stock"}
          </ActionButton>
        </View>
      }
      onClose={() => backTo(router, shopId)}
      sub={entry?.business.name}
      title={item.name}
    >
      <View style={{ paddingHorizontal: FLAT_GUTTER, paddingTop: 4 }}>
        <CatalogPhoto
          path={option?.photoUrl ?? item.photoUrl}
          radius={20}
          size="full"
          variant="card"
        />
      </View>
      <View style={{ gap: 6, paddingHorizontal: FLAT_GUTTER, paddingTop: 16 }}>
        <Text
          accessibilityRole="header"
          className="text-[22px] font-extrabold [-rn-line-height:28] text-foreground"
        >
          {item.name}
        </Text>
        <Text className="text-[20px] font-extrabold tabular-nums text-foreground">
          {typeof price === "number"
            ? shopMoney(price, currency)
            : "Ask the shop"}
        </Text>
        {stockLine(option) ? (
          <Text className="text-[14px] text-muted-foreground">
            {stockLine(option)}
          </Text>
        ) : null}
      </View>
      {item.options.length > 1 ? (
        <>
          <FlatSection title="Options" />
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              gap: 8,
              paddingHorizontal: FLAT_GUTTER,
            }}
          >
            {item.options.map((candidate) => {
              const on = candidate.id === optionId
              return (
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  className={`min-h-10 justify-center rounded-full border px-3.5 ${
                    on ? "border-foreground bg-foreground" : "border-border"
                  }`}
                  haptic="selection"
                  key={candidate.id}
                  onPress={() => setOptionId(candidate.id)}
                >
                  <Text
                    className={`text-[14px] font-bold ${on ? "text-background" : "text-foreground"}`}
                  >
                    {candidate.name}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </>
      ) : null}
      {item.description ? (
        <>
          <FlatSection title="About" />
          <Text className="px-[18px] text-[15px] [-rn-line-height:22] text-foreground">
            {item.description}
          </Text>
        </>
      ) : null}
      <View style={{ height: 14 }} />
      <FlatRows>
        <FlatRow
          end={
            <QuantityStepper
              label={item.name}
              onChange={setQuantity}
              value={quantity}
            />
          }
          title="Quantity"
        />
        <FlatRow
          lead={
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
                color={colors.foreground}
                name="Truck"
              />
            </View>
          }
          sub="Choose at checkout"
          title="Pickup or delivery"
        />
      </FlatRows>
    </FlatScreen>
  )
}

/** Search the shop's catalog. */
export function ShopSearchScreen({ shopId }: { shopId: string }) {
  const router = useRouter()
  const auth = useAuthContext()
  const colors = useFlatColors()
  const { entry } = useFollowedShop(shopId)
  const [text, setText] = useState("")
  const [q, setQ] = useState("")
  const [added, setAdded] = useState<string | null>(null)
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), 300)
    return () => clearTimeout(timer)
  }, [text])
  const searching = text.trim().length >= 2
  const settled = searching && text.trim() === q
  const { query, items, first } = useShopCatalog(shopId, { q }, settled)
  const currency =
    first?.business.currencyCode ?? entry?.business.currencyCode ?? "NGN"
  return (
    <FlatScreen
      scroll={false}
      onClose={() => backTo(router, shopId)}
      sub={entry?.business.name}
      title="Search"
    >
      <FlatList
        key={q}
        keyboardShouldPersistTaps="handled"
        data={settled ? items : []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingBottom: 24 }}
        ListHeaderComponent={
          settled && items.length ? (
            <>
              <FlatSection first title={`Results for “${q}”`} />
              {added ? (
                <Text
                  accessibilityLiveRegion="polite"
                  className="px-[18px] pb-2 text-[14px] font-bold text-foreground"
                >
                  {added}
                </Text>
              ) : null}
            </>
          ) : null
        }
        ListEmptyComponent={
          !searching ? (
            <FlatEmpty
              icon="Search"
              title="Find a product"
              message="Enter at least two letters to search this shop."
            />
          ) : !settled || query.isPending ? (
            <ActivityIndicator
              color={colors.primary}
              style={{ marginTop: 32 }}
            />
          ) : query.isError ? (
            <FlatEmpty
              icon="WifiOff"
              title="Search couldn’t load"
              message={query.error.message}
              actionLabel="Try again"
              onAction={() => void query.refetch()}
            />
          ) : (
            <FlatEmpty
              icon="Search"
              message="Try another word, or browse the categories."
              title={`Nothing for “${q}”`}
            />
          )
        }
        ListFooterComponent={
          settled && query.hasNextPage ? (
            <ActionButton
              isLoading={query.isFetchingNextPage}
              disabled={query.isFetching}
              onPress={() => void query.fetchNextPage({ cancelRefetch: false })}
            >
              {query.isFetchNextPageError ? "Try again" : "Show more products"}
            </ActionButton>
          ) : null
        }
        renderItem={({ item, index }) => (
          <ProductRow
            currencyCode={currency}
            divider={index > 0}
            item={item}
            key={item.id}
            onAdd={() => {
              const option = buyableOption(item)
              const userId = auth.profile?.id
              if (!option || !userId) return
              if (item.options.length > 1) {
                router.push(`${shopHref(shopId)}/product/${item.id}` as never)
                return
              }
              setAdded(addOptionToCart(userId, shopId, item, option))
            }}
            onOpen={() =>
              router.push(`${shopHref(shopId)}/product/${item.id}` as never)
            }
          />
        )}
      />
      <BottomSearchFooter
        accessibilityLabel="Search products"
        alwaysShowSearch
        autoFocus
        maxLength={120}
        onChangeText={(value) => {
          setText(value)
          setAdded(null)
        }}
        placeholder={`Search ${entry?.business.name ?? "the shop"}`}
        position="relative"
        testID="shop-search-input"
        totalCount={items.length}
        value={text}
      />
    </FlatScreen>
  )
}
