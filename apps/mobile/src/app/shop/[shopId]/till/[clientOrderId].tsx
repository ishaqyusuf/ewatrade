import { ShopTillScreen } from "@/components/mobile/shopper/shop-till-screen"
import { useLocalSearchParams } from "expo-router"

/** Pay at the till: the order's QR for the cashier. */
export default function ShopTillRoute() {
  const { shopId, clientOrderId } = useLocalSearchParams<{
    shopId: string
    clientOrderId: string
  }>()
  return (
    <ShopTillScreen
      clientOrderId={String(clientOrderId)}
      shopId={String(shopId)}
    />
  )
}
