import { ShopHomeScreen } from "@/components/mobile/shopper/shop-home-screen"
import { useLocalSearchParams } from "expo-router"

/** A followed shop: In store / Order online. */
export default function ShopHomeRoute() {
  const { shopId } = useLocalSearchParams<{ shopId: string }>()
  return <ShopHomeScreen key={shopId} shopId={String(shopId)} />
}
