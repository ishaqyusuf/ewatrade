import { ShopOrderScreen } from "@/components/mobile/shopper/shop-order-screen"
import { useLocalSearchParams } from "expo-router"

/** An in-store order with the docked camera. */
export default function ShopOrderRoute() {
  const { shopId, clientOrderId } = useLocalSearchParams<{
    shopId: string
    clientOrderId: string
  }>()
  return (
    <ShopOrderScreen
      clientOrderId={String(clientOrderId)}
      shopId={String(shopId)}
    />
  )
}
