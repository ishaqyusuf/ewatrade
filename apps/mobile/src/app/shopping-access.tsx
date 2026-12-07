import { ShoppingAccessScreen } from "@/components/mobile/shopping/shopping-access-screen"
import { isShoppingErrandEnabled } from "@/lib/feature-flags"
import { Redirect } from "expo-router"

/** Owner/admin: the private shopping access code and who joined with it. */
export default function ShoppingAccessRoute() {
  if (!isShoppingErrandEnabled()) return <Redirect href="/" />
  return <ShoppingAccessScreen />
}
