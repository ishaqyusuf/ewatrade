import { ShopSentScreen } from "@/components/mobile/shopper/shop-cart-screen"
import { useLocalSearchParams } from "expo-router"

/** Order sent: the receipt page shows how to pay. */
export default function ShopSentRoute() {
  const { shopId } = useLocalSearchParams<{ shopId: string }>()
  return <ShopSentScreen shopId={String(shopId)} />
}
