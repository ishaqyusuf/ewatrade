import { ShoppingSecureScreen } from "@/components/mobile/shopping/shopping-secure-screen"
import { useAuthContext } from "@/hooks/use-auth"
import { isShoppingErrandEnabled } from "@/lib/feature-flags"
import { Redirect, useLocalSearchParams } from "expo-router"

/** "Keep access on any phone": right after joining, or from the trip reminder. */
export default function ShoppingSecureRoute() {
  const { from } = useLocalSearchParams<{ from?: string }>()
  const auth = useAuthContext()
  if (!isShoppingErrandEnabled()) return <Redirect href="/" />
  if (!auth.isAuthenticated) return <Redirect href="/login" />
  return (
    <ShoppingSecureScreen from={typeof from === "string" ? from : undefined} />
  )
}
