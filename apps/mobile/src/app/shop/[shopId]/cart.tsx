import { ShopCartScreen } from "@/components/mobile/shopper/shop-cart-screen"
import { useLocalSearchParams } from "expo-router"

/** The online cart at this shop. */
export default function ShopCartRoute() {
  const { shopId } = useLocalSearchParams<{ shopId: string }>()
  return <ShopCartScreen shopId={String(shopId)} />
}
