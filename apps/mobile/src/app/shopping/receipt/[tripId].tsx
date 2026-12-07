import { ReceiptEntryScreen } from "@/components/mobile/shopping/receipt/receipt-entry-screen"
import { isShoppingErrandEnabled } from "@/lib/feature-flags"
import { Redirect, Stack, useLocalSearchParams } from "expo-router"

export default function ShoppingReceiptRoute() {
  const { tripId, photo } = useLocalSearchParams<{
    tripId?: string
    photo?: string
  }>()
  if (!isShoppingErrandEnabled() || typeof tripId !== "string" || !tripId)
    return <Redirect href="/" />
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <ReceiptEntryScreen
        key={tripId}
        openCamera={photo === "1"}
        tripId={tripId}
      />
    </>
  )
}
