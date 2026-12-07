import { TripDetailScreen } from "@/components/mobile/shopping/trips/trip-detail-screen"
import { isShoppingErrandEnabled } from "@/lib/feature-flags"
import { Redirect, Stack, useLocalSearchParams } from "expo-router"

export default function ShoppingTripDetailRoute() {
  const { tripId } = useLocalSearchParams<{ tripId?: string }>()
  if (!isShoppingErrandEnabled() || typeof tripId !== "string" || !tripId)
    return <Redirect href="/" />
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <TripDetailScreen key={tripId} tripId={tripId} />
    </>
  )
}
