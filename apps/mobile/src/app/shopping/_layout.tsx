import { useShoppingSync } from "@/components/mobile/shopping/trip/use-shopping-sync"
import { useAuthContext } from "@/hooks/use-auth"
import { isShoppingErrandEnabled } from "@/lib/feature-flags"
import { Redirect, Stack } from "expo-router"

/**
 * Shopping errand (runner + owner). Every screen here draws its own chrome,
 * and the trip queue syncs while any Shopping screen is open.
 */
export default function ShoppingLayout() {
  const auth = useAuthContext()
  if (!isShoppingErrandEnabled()) return <Redirect href="/" />
  if (!auth.isAuthenticated) return <Redirect href="/login" />
  return <ShoppingStack />
}

function ShoppingStack() {
  useShoppingSync()
  return <Stack screenOptions={{ headerShown: false }} />
}
