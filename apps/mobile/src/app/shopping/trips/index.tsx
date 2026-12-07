import { OwnerTripsScreen } from "@/components/mobile/shopping/trips/owner-trips-screen"
import { isShoppingErrandEnabled } from "@/lib/feature-flags"
import { Redirect, Stack } from "expo-router"

export default function ShoppingTripsRoute() {
  if (!isShoppingErrandEnabled()) return <Redirect href="/" />
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <OwnerTripsScreen />
    </>
  )
}
