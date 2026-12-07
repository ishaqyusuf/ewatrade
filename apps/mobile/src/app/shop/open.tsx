import { ShopScanScreen } from "@/components/mobile/shopper/shop-scan-screen"
import { shoppingTokenFromText } from "@/components/mobile/shopping/shopping-errors"
import { Redirect, useLocalSearchParams } from "expo-router"

/** A shop link (`/s/<token>`) or a shop code from another scanner. */
export default function ShopOpenRoute() {
  const { token } = useLocalSearchParams<{ token?: string }>()
  const value = typeof token === "string" ? shoppingTokenFromText(token) : null
  if (!value) return <Redirect href={"/shop/scan" as never} />
  return <ShopScanScreen initialToken={value} />
}
