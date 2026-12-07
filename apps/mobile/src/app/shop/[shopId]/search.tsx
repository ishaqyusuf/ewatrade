import { ShopSearchScreen } from "@/components/mobile/shopper/shop-product-screen"
import { useLocalSearchParams } from "expo-router"

/** Search the shop's online catalog. */
export default function ShopSearchRoute() {
  const { shopId } = useLocalSearchParams<{ shopId: string }>()
  return <ShopSearchScreen shopId={String(shopId)} />
}
