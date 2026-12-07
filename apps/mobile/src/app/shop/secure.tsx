import { ShopSecureScreen } from "@/components/mobile/shopper/shop-secure-screen"
import { useAuthContext } from "@/hooks/use-auth"
import { Redirect } from "expo-router"

/** "Keep your shops": a guest adds a sign-in. */
export default function ShopSecureRoute() {
  const auth = useAuthContext()
  if (!auth.isAuthenticated)
    return <Redirect href={"/shop/continue" as never} />
  return <ShopSecureScreen />
}
