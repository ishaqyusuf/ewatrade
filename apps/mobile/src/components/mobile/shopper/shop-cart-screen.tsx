import { ActionButton } from "@/components/mobile/action-button"
import { FormField } from "@/components/mobile/form-field"
import {
  FLAT_GUTTER,
  FlatBanner,
  FlatEmpty,
  FlatIconButton,
  FlatRow,
  FlatRows,
  FlatScreen,
  FlatSection,
  FlatTabs,
  FlatTotal,
  useFlatColors,
} from "@/components/mobile/shopping/flat"
import {
  UndoBar,
  type UndoNotice,
} from "@/components/mobile/shopping/trip/cart-parts"
import { Icon } from "@/components/ui/icon"
import { Text } from "@/components/ui/text"
import { useAuthContext } from "@/hooks/use-auth"
import { useTRPC, useTRPCClient } from "@/trpc/client"
import { useQuery } from "@tanstack/react-query"
import * as Crypto from "expo-crypto"
import { Redirect, useLocalSearchParams, useRouter } from "expo-router"
import * as WebBrowser from "expo-web-browser"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Text as NativeText, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import {
  type CartLine,
  cartCount,
  cartKey,
  cartTotal,
  clearCart,
  removeFromCart,
  repriceCart,
  restoreCartLine,
  setCartQuantity,
  useCartLines,
} from "./online-cart-store"
import { itemsLabel, shopMoney, shopperErrorMessage } from "./shopper-format"
import { CatalogPhoto, QuantityStepper, TextButton } from "./shopper-parts"
import { shopHref, useFollowedShop } from "./use-shopper"

function useCartCheck(shopId: string, lines: readonly CartLine[]) {
  const trpc = useTRPC()
  const auth = useAuthContext()
  const userId = auth.profile?.id ?? null
  const check = useQuery(
    trpc.shop.online.check.queryOptions(
      {
        businessId: shopId,
        lines: lines.map((line) => ({
          itemId: line.itemId,
          offeringId: line.offeringId,
          quantity: line.quantity,
        })),
      },
      { enabled: lines.length > 0, retry: false, staleTime: 15_000 },
    ),
  )
  useEffect(() => {
    if (!check.data || !userId) return
    repriceCart(cartKey(userId, shopId), check.data.lines)
  }, [check.data, shopId, userId])
  const problems = useMemo(() => {
    const map = new Map<string, string>()
    for (const line of check.data?.lines ?? []) {
      if (!line.available) map.set(line.offeringId, "No longer available")
      else if (!line.enough)
        map.set(
          line.offeringId,
          line.stock ? `Only ${line.stock} left` : "Not enough in stock",
        )
    }
    return map
  }, [check.data])
  return { check, problems }
}

/** Online cart (Workshop shopper-app 01, group 3). */
export function ShopCartScreen({ shopId }: { shopId: string }) {
  const router = useRouter()
  const auth = useAuthContext()
  const colors = useFlatColors()
  const insets = useSafeAreaInsets()
  const userId = auth.profile?.id ?? null
  const { entry } = useFollowedShop(shopId)
  const lines = useCartLines(userId, shopId)
  const { problems } = useCartCheck(shopId, lines)
  const [notice, setNotice] = useState<UndoNotice | null>(null)
  const dismissNotice = useCallback(() => setNotice(null), [])
  if (!auth.isAuthenticated || !userId)
    return <Redirect href={"/shop/continue" as never} />
  const key = cartKey(userId, shopId)
  const currency = entry?.business.currencyCode ?? "NGN"
  const back = () => {
    if (router.canGoBack()) router.back()
    else router.replace(`${shopHref(shopId)}?tab=online` as never)
  }
  return (
    <View style={{ flex: 1 }}>
      <FlatScreen
        footer={
          lines.length ? (
            <ActionButton
              disabled={problems.size > 0}
              onPress={() =>
                router.push(`${shopHref(shopId)}/checkout` as never)
              }
              testID="shop-cart-checkout"
              tone="gold"
            >
              Checkout
            </ActionButton>
          ) : undefined
        }
        onClose={back}
        sub={entry?.business.name}
        testID="shop-cart"
        title="Cart"
      >
        {lines.length ? (
          <>
            <FlatTotal
              amount={shopMoney(cartTotal(lines), currency)}
              label="Cart total"
              sub={`${itemsLabel(cartCount(lines))} · delivery at checkout`}
            />
            {problems.size ? (
              <View
                style={{ paddingBottom: 8, paddingHorizontal: FLAT_GUTTER }}
              >
                <FlatBanner icon="Info" tone="warn">
                  Some items changed. Remove them or lower the quantity to check
                  out.
                </FlatBanner>
              </View>
            ) : null}
            <FlatRows>
              {lines.map((line) => (
                <FlatRow
                  alignTop
                  end={
                    <View style={{ alignItems: "flex-end", gap: 8 }}>
                      <NativeText
                        style={{
                          color: colors.foreground,
                          fontSize: 16,
                          fontVariant: ["tabular-nums"],
                          fontWeight: "800",
                        }}
                      >
                        {shopMoney(line.priceMinor * line.quantity, currency)}
                      </NativeText>
                      <View
                        style={{
                          alignItems: "center",
                          flexDirection: "row",
                          gap: 2,
                        }}
                      >
                        <QuantityStepper
                          label={line.name}
                          onChange={(quantity) =>
                            setCartQuantity(key, line.offeringId, quantity)
                          }
                          size={30}
                          value={line.quantity}
                        />
                        <FlatIconButton
                          icon="Trash"
                          label={`Remove ${line.name}`}
                          onPress={() => {
                            const removed = removeFromCart(key, line.offeringId)
                            if (!removed) return
                            setNotice({
                              id: Date.now(),
                              text: `Removed ${line.name}`,
                              undo: () =>
                                restoreCartLine(
                                  key,
                                  removed.line,
                                  removed.index,
                                ),
                            })
                          }}
                        />
                      </View>
                    </View>
                  }
                  key={line.offeringId}
                  lead={<CatalogPhoto path={line.photoUrl} size={52} />}
                  leadWidth={52}
                  sub={
                    problems.get(line.offeringId) ??
                    `${shopMoney(line.priceMinor, currency)} each${
                      line.optionName ? ` · ${line.optionName}` : ""
                    }`
                  }
                  title={line.name}
                />
              ))}
            </FlatRows>
          </>
        ) : (
          <FlatEmpty
            actionLabel="Browse the shop"
            icon="ShoppingCart"
            message="Add something from the catalog to order it online."
            onAction={back}
            title="Your cart is empty"
          />
        )}
      </FlatScreen>
      <UndoBar
        bottom={insets.bottom + 96}
        notice={notice}
        onDone={dismissNotice}
      />
    </View>
  )
}

/**
 * Checkout: pickup or delivery and the shopper's details, then "Send order".
 * The business confirms and sets delivery; payment comes after, on the
 * storefront's secure receipt page ("Order sent").
 */
export function ShopCheckoutScreen({ shopId }: { shopId: string }) {
  const router = useRouter()
  const client = useTRPCClient()
  const auth = useAuthContext()
  const colors = useFlatColors()
  const userId = auth.profile?.id ?? null
  const { entry } = useFollowedShop(shopId)
  const lines = useCartLines(userId, shopId)
  const { check, problems } = useCartCheck(shopId, lines)
  const offered = check.data?.fulfilment ?? ["pickup", "delivery"]
  const [fulfilment, setFulfilment] = useState<"pickup" | "delivery">(
    "delivery",
  )
  const [name, setName] = useState(
    auth.profile?.name && auth.profile.name !== "Shopper"
      ? auth.profile.name
      : "",
  )
  const [phone, setPhone] = useState("")
  const [address, setAddress] = useState("")
  const [notes, setNotes] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  // Same id for retries of this checkout: a replay can't double the order.
  const requestId = useRef(Crypto.randomUUID())

  useEffect(() => {
    if (offered.length === 1 && offered[0] && offered[0] !== fulfilment)
      setFulfilment(offered[0])
  }, [fulfilment, offered])

  if (!auth.isAuthenticated || !userId)
    return <Redirect href={"/shop/continue" as never} />
  if (!lines.length)
    return <Redirect href={`${shopHref(shopId)}/cart` as never} />

  const currency = entry?.business.currencyCode ?? "NGN"
  const shopName = entry?.business.name ?? "The shop"

  const send = async () => {
    const next: Record<string, string> = {}
    if (name.trim().length < 2) next.customerName = "Enter your name."
    if (phone.trim().length < 7)
      next.customerPhone = "Enter your WhatsApp number."
    if (fulfilment === "delivery" && address.trim().length < 5)
      next.deliveryAddress = "Enter the delivery address."
    setErrors(next)
    if (Object.keys(next).length) return
    setSending(true)
    setError(null)
    try {
      const result = await client.shop.online.submit.mutate({
        businessId: shopId,
        order: {
          clientRequestId: requestId.current,
          lines: lines.map((line) => ({
            itemId: line.itemId,
            offeringId: line.offeringId,
            quantity: String(line.quantity),
            observedUnitPriceMinor: line.priceMinor,
          })),
          customerName: name.trim(),
          customerPhone: phone.trim(),
          fulfilment,
          ...(fulfilment === "delivery"
            ? { deliveryAddress: address.trim() }
            : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        },
      })
      if (!result.ok) {
        setErrors(
          result.fields
            ? Object.fromEntries(
                Object.entries(result.fields).map(([field, messages]) => [
                  field,
                  Array.isArray(messages)
                    ? String(messages[0] ?? "")
                    : String(messages),
                ]),
              )
            : {},
        )
        setError(result.message)
        return
      }
      clearCart(cartKey(userId, shopId))
      router.replace(
        `${shopHref(shopId)}/sent?reference=${encodeURIComponent(
          result.reference,
        )}&receipt=${encodeURIComponent(result.receiptUrl)}` as never,
      )
    } catch (cause) {
      setError(
        shopperErrorMessage(cause, "We couldn’t send your order. Try again."),
      )
    } finally {
      setSending(false)
    }
  }

  return (
    <FlatScreen
      footer={
        <View style={{ gap: 6 }}>
          {error ? (
            <Text
              accessibilityLiveRegion="polite"
              className="text-center text-[14px] [-rn-line-height:20] text-destructive"
            >
              {error}
            </Text>
          ) : null}
          <ActionButton
            disabled={sending || problems.size > 0}
            isLoading={sending}
            onPress={() => void send()}
            testID="shop-checkout-send"
            tone="gold"
          >
            Send order
          </ActionButton>
        </View>
      }
      keyboard
      onClose={() => router.back()}
      sub={shopName}
      testID="shop-checkout"
      title="Checkout"
    >
      {offered.length > 1 ? (
        <FlatTabs
          onChange={setFulfilment}
          tabs={[
            { icon: "Truck", key: "delivery", label: "Delivery" },
            { icon: "Store", key: "pickup", label: "Pickup" },
          ]}
          value={fulfilment}
        />
      ) : null}
      <FlatSection first={offered.length <= 1} title="Your details" />
      <View style={{ gap: 12, paddingHorizontal: FLAT_GUTTER }}>
        <FormField
          autoComplete="name"
          error={errors.customerName}
          label="Name"
          onChangeText={setName}
          value={name}
        />
        <FormField
          autoComplete="tel"
          error={errors.customerPhone}
          keyboardType="phone-pad"
          label="WhatsApp number"
          leadingIcon="WhatsApp"
          onChangeText={setPhone}
          value={phone}
        />
        {fulfilment === "delivery" ? (
          <FormField
            autoComplete="street-address"
            error={errors.deliveryAddress}
            label="Delivery address"
            leadingIcon="MapPin"
            multiline
            onChangeText={setAddress}
            value={address}
          />
        ) : null}
        <FormField
          error={errors.notes}
          label="Note for the shop (optional)"
          onChangeText={setNotes}
          value={notes}
        />
      </View>
      <FlatSection title="Summary" />
      <FlatRows>
        {lines.map((line) => (
          <FlatRow
            end={
              <NativeText
                style={{
                  color: colors.foreground,
                  fontSize: 15,
                  fontVariant: ["tabular-nums"],
                  fontWeight: "700",
                }}
              >
                {shopMoney(line.priceMinor * line.quantity, currency)}
              </NativeText>
            }
            key={line.offeringId}
            minHeight={52}
            title={`${line.quantity} × ${line.name}`}
          />
        ))}
        <FlatRow
          end={
            <NativeText
              style={{
                color: colors.foreground,
                fontSize: 17,
                fontVariant: ["tabular-nums"],
                fontWeight: "800",
              }}
            >
              {shopMoney(cartTotal(lines), currency)}
            </NativeText>
          }
          sub={
            fulfilment === "delivery"
              ? `${shopName} adds the delivery fee when it confirms`
              : `Pick up at ${shopName}`
          }
          title="Items total"
        />
      </FlatRows>
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: 8,
          paddingHorizontal: FLAT_GUTTER,
          paddingTop: 14,
        }}
      >
        <Icon
          className="size-[16px]"
          color={colors.mutedForeground}
          name="WhatsApp"
        />
        <Text className="flex-1 text-[14px] [-rn-line-height:20] text-muted-foreground">
          {`${shopName} sends updates to your WhatsApp. You pay once it confirms the order.`}
        </Text>
      </View>
    </FlatScreen>
  )
}

/** "Order sent": the business confirms; the receipt page shows how to pay. */
export function ShopSentScreen({ shopId }: { shopId: string }) {
  const router = useRouter()
  const colors = useFlatColors()
  const { reference, receipt } = useLocalSearchParams<{
    reference?: string
    receipt?: string
  }>()
  const { entry } = useFollowedShop(shopId)
  const shopName = entry?.business.name ?? "The shop"
  const home = () => router.replace(`${shopHref(shopId)}?tab=online` as never)
  const steps = [
    ["Order sent", `${shopName} has your order`, true],
    ["Confirmed", `${shopName} checks stock and confirms your order`, false],
    ["Pay", "The payment link shows on your receipt page", false],
  ] as const
  return (
    <FlatScreen
      footer={
        <View style={{ gap: 8 }}>
          {typeof receipt === "string" && receipt ? (
            <ActionButton
              icon="Receipt"
              onPress={() => void WebBrowser.openBrowserAsync(receipt)}
              testID="shop-sent-receipt"
              tone="gold"
            >
              Open receipt page
            </ActionButton>
          ) : null}
          <TextButton label="Keep shopping" onPress={home} />
        </View>
      }
      kind="close"
      onClose={home}
      testID="shop-sent"
      title=""
    >
      <View
        style={{
          alignItems: "center",
          gap: 10,
          paddingHorizontal: 28,
          paddingTop: 24,
        }}
      >
        <View
          style={{
            alignItems: "center",
            backgroundColor: colors.mint,
            borderRadius: 32,
            height: 64,
            justifyContent: "center",
            width: 64,
          }}
        >
          <Icon
            className="size-[30px]"
            color={colors.mintForeground}
            name="Check"
          />
        </View>
        <Text
          accessibilityRole="header"
          className="text-[26px] font-extrabold tracking-[-0.5px] [-rn-line-height:32] text-foreground"
        >
          Order sent
        </Text>
        <Text className="text-center text-[16px] [-rn-line-height:22] text-muted-foreground">
          {reference ? `Order ${reference} · ${shopName}` : shopName}
        </Text>
      </View>
      <FlatSection title="What happens next" />
      <FlatRows>
        {steps.map(([title, sub, done]) => (
          <FlatRow
            key={title}
            lead={
              <View
                style={{
                  alignItems: "center",
                  height: 40,
                  justifyContent: "center",
                  width: 40,
                }}
              >
                <View
                  style={{
                    alignItems: "center",
                    backgroundColor: done ? colors.mint : "transparent",
                    borderColor: done ? colors.mint : colors.line,
                    borderRadius: 12,
                    borderWidth: 2,
                    height: 24,
                    justifyContent: "center",
                    width: 24,
                  }}
                >
                  {done ? (
                    <Icon
                      className="size-[14px]"
                      color={colors.mintForeground}
                      name="Check"
                    />
                  ) : null}
                </View>
              </View>
            }
            sub={sub}
            title={title}
          />
        ))}
      </FlatRows>
    </FlatScreen>
  )
}
