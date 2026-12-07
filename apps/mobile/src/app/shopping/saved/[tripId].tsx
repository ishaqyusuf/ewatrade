import { TripSavedScreen } from "@/components/mobile/shopping/receipt/trip-saved-screen"
import { isShoppingErrandEnabled } from "@/lib/feature-flags"
import { Redirect, Stack, useLocalSearchParams } from "expo-router"

export default function ShoppingTripSavedRoute() {
  const { tripId } = useLocalSearchParams<{ tripId?: string }>()
  if (!isShoppingErrandEnabled() || typeof tripId !== "string" || !tripId)
    return <Redirect href="/" />
  return (
    <>
      <Stack.Screen options={{ gestureEnabled: false, headerShown: false }} />
      <TripSavedScreen key={tripId} tripId={tripId} />
    </>
  )
}
