import { ActionButton } from "@/components/mobile/action-button"
import {
  FlatScreen,
  FlatWaiting,
  useFlatColors,
} from "@/components/mobile/shopping/flat"
import { shoppingQrPath } from "@/components/mobile/shopping/shopping-code-qr"
import { Text } from "@/components/ui/text"
import { useAuthContext } from "@/hooks/use-auth"
import { LAGOON } from "@/lib/brand-theme"
import { useTRPCClient } from "@/trpc/client"
import { Redirect, useRouter } from "expo-router"
import { useMemo, useState } from "react"
import { ActivityIndicator, View } from "react-native"
import Svg, { Path, Rect } from "react-native-svg"
import { summarizeOrder } from "./order-model"
import { useShopperOrderStore, writeLocalOrder } from "./order-store"
import { orderHref } from "./shop-orders-body"
import {
  itemsLabel,
  orderNumber,
  shopMoney,
  shopperErrorMessage,
} from "./shopper-format"
import { TextButton } from "./shopper-parts"
import { useOrderSync } from "./use-order-sync"
import { shopHref, useFollowedShop } from "./use-shopper"

const QR_SIZE = 248
const QUIET = 4

/**
 * Pay at the till (Workshop shopper-app 01, group 4): the locked order's QR
 * for the cashier, and "Unlock to add items" (back to OPEN; the code stops
 * working). Being checked / paid arrive with the cashier side (H6).
 */
export function ShopTillScreen({
  shopId,
  clientOrderId,
}: {
  shopId: string
  clientOrderId: string
}) {
  const router = useRouter()
  const client = useTRPCClient()
  const auth = useAuthContext()
  const colors = useFlatColors()
  const userId = auth.profile?.id ?? null
  const { entry } = useFollowedShop(shopId)
  const order = useShopperOrderStore((store) =>
    userId ? store.byUser[userId]?.[clientOrderId] : undefined,
  )
  const hydrated = useShopperOrderStore((store) => store.hasHydrated)
  useOrderSync(userId, clientOrderId)
  const [unlocking, setUnlocking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const qrValue = order?.till?.qrValue ?? null
  const qr = useMemo(
    () => (qrValue ? shoppingQrPath(qrValue) : null),
    [qrValue],
  )

  if (!auth.isAuthenticated)
    return <Redirect href={"/shop/continue" as never} />
  if (!hydrated) return <FlatWaiting />
  if (!order) return <Redirect href={shopHref(shopId) as never} />
  if (order.status === "OPEN")
    return <Redirect href={orderHref(shopId, clientOrderId) as never} />

  const summary = summarizeOrder(order)
  const close = () => router.replace(shopHref(shopId) as never)

  const unlock = async () => {
    if (!order.serverOrderId || !userId) return
    setUnlocking(true)
    setError(null)
    try {
      const { order: reopened } = await client.shop.orders.reopen.mutate({
        orderId: order.serverOrderId,
      })
      writeLocalOrder(userId, clientOrderId, (current) => ({
        ...current,
        status: reopened.status,
        till: reopened.till,
      }))
      router.replace(orderHref(shopId, clientOrderId) as never)
    } catch (cause) {
      setError(shopperErrorMessage(cause, "We couldn’t unlock the order."))
    } finally {
      setUnlocking(false)
    }
  }

  const cancelled = order.status === "CANCELLED"
  const scale = qr ? QR_SIZE / (qr.size + QUIET * 2) : 1

  return (
    <FlatScreen
      closeLabel="Close"
      footer={
        cancelled ? (
          <ActionButton onPress={close} tone="gold">
            Back to the shop
          </ActionButton>
        ) : (
          <TextButton
            label={unlocking ? "Unlocking…" : "Unlock to add items"}
            onPress={() => void unlock()}
            testID="shop-till-unlock"
          />
        )
      }
      kind="close"
      onClose={close}
      testID="shop-till"
      title=""
    >
      <View
        style={{
          alignItems: "center",
          gap: 14,
          paddingHorizontal: 24,
          paddingTop: 16,
        }}
      >
        <Text
          accessibilityRole="header"
          className="text-center text-[24px] font-extrabold tracking-[-0.4px] [-rn-line-height:30] text-foreground"
        >
          {cancelled ? "This order was cancelled" : "Show this to the cashier"}
        </Text>
        {cancelled ? null : (
          <View
            accessibilityLabel={`Order code for order ${orderNumber(clientOrderId)}`}
            accessibilityRole="image"
            style={{
              alignItems: "center",
              backgroundColor: LAGOON.light.paper,
              borderRadius: 20,
              height: QR_SIZE,
              justifyContent: "center",
              width: QR_SIZE,
            }}
            testID="shop-till-qr"
          >
            {qr ? (
              <Svg
                height={QR_SIZE}
                viewBox={`0 0 ${QR_SIZE} ${QR_SIZE}`}
                width={QR_SIZE}
              >
                <Rect
                  fill={LAGOON.light.paper}
                  height={QR_SIZE}
                  rx={20}
                  width={QR_SIZE}
                />
                <Path
                  d={qr.path}
                  fill={LAGOON.light.ink}
                  transform={`translate(${QUIET * scale} ${QUIET * scale}) scale(${scale})`}
                />
              </Svg>
            ) : (
              <ActivityIndicator color={LAGOON.light.ink} />
            )}
          </View>
        )}
        <Text className="text-[18px] font-extrabold text-foreground">
          {`Order #${orderNumber(clientOrderId)}`}
        </Text>
        <Text className="text-center text-[16px] [-rn-line-height:22] text-muted-foreground">
          {`${shopMoney(summary.pricedTotalMinor, order.currencyCode)} · ${itemsLabel(summary.itemCount)}${
            summary.missingPriceLineCount ? " · the cashier adds the rest" : ""
          }`}
        </Text>
        {entry ? (
          <Text className="text-center text-[15px] text-muted-foreground">
            {entry.business.name}
          </Text>
        ) : null}
        {error ? (
          <Text
            accessibilityLiveRegion="polite"
            className="text-center text-[15px] text-destructive"
          >
            {error}
          </Text>
        ) : null}
        {unlocking ? <ActivityIndicator color={colors.foreground} /> : null}
      </View>
    </FlatScreen>
  )
}
