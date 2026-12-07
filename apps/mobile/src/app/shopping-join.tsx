import { ShoppingScanScreen } from "@/components/mobile/shopping/shopping-scan-screen"
import { isShoppingErrandEnabled } from "@/lib/feature-flags"
import { Redirect, useLocalSearchParams } from "expo-router"

/**
 * Scan-to-join. Without a token it opens the QR camera (login-screen "Scan
 * code"); with one (a `/s/<token>` link via `+native-intent`) it checks that
 * code straight away.
 */
export default function ShoppingJoinRoute() {
  const { token } = useLocalSearchParams<{ token?: string }>()
  if (!isShoppingErrandEnabled()) return <Redirect href="/" />
  const value = typeof token === "string" ? token : ""
  const initialToken = /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined
  return (
    <ShoppingScanScreen
      key={initialToken ?? "camera"}
      initialToken={initialToken}
    />
  )
}
