import { ShopProductScreen } from "@/components/mobile/shopper/shop-product-screen"
import { useLocalSearchParams } from "expo-router"

/** One product in the shop's online catalog. */
export default function ShopProductRoute() {
  const { shopId, itemId } = useLocalSearchParams<{
    shopId: string
    itemId: string
  }>()
  return <ShopProductScreen itemId={String(itemId)} shopId={String(shopId)} />
}
