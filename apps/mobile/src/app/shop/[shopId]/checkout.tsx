import { ShopCheckoutScreen } from "@/components/mobile/shopper/shop-cart-screen"
import { useLocalSearchParams } from "expo-router"

/** Pickup or delivery and the shopper's details. */
export default function ShopCheckoutRoute() {
  const { shopId } = useLocalSearchParams<{ shopId: string }>()
  return <ShopCheckoutScreen shopId={String(shopId)} />
}
