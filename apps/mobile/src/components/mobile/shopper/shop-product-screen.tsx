import { ActionButton } from "@/components/mobile/action-button"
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
import { ActivityIndicator, TextInput, View } from "react-native"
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
  const { query, items } = useShopCatalog(shopId, { q }, q.length >= 2)
  const currency = entry?.business.currencyCode ?? "NGN"
  return (
    <FlatScreen
      keyboard
      onClose={() => backTo(router, shopId)}
      sub={entry?.business.name}
      title="Search"
    >
      <View style={{ paddingBottom: 8, paddingHorizontal: FLAT_GUTTER }}>
        <View
          style={{
            alignItems: "center",
            backgroundColor: colors.muted,
            borderRadius: 14,
            flexDirection: "row",
            gap: 8,
            minHeight: 48,
            paddingHorizontal: 14,
          }}
        >
          <Icon
            className="size-[18px]"
            color={colors.mutedForeground}
            name="Search"
          />
          <TextInput
            accessibilityLabel="Search products"
            autoCorrect={false}
            autoFocus
            onChangeText={setText}
            placeholder={`Search ${entry?.business.name ?? "the shop"}`}
            placeholderTextColor={colors.mutedForeground}
            returnKeyType="search"
            style={{
              color: colors.foreground,
              flex: 1,
              fontSize: 16,
              paddingVertical: 10,
            }}
            testID="shop-search-input"
            value={text}
          />
        </View>
      </View>
      {q.length < 2 ? null : query.isPending ? (
        <ActivityIndicator
          color={colors.mutedForeground}
          style={{ marginTop: 32 }}
        />
      ) : items.length ? (
        <>
          <FlatSection
            first
            title={`${items.length} result${items.length === 1 ? "" : "s"} for “${q}”`}
          />
          {added ? (
            <Text className="px-[18px] pb-2 text-[14px] font-bold text-foreground">
              {added}
            </Text>
          ) : null}
          {items.map((item, index) => (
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
          ))}
        </>
      ) : (
        <FlatEmpty
          icon="Search"
          message="Try another word, or browse the categories."
          title={`Nothing for “${q}”`}
        />
      )}
    </FlatScreen>
  )
}
