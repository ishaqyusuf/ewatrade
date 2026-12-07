import { NoBarcodeScreen } from "@/components/mobile/shopping/trip/no-barcode-screen"
import { Redirect, useLocalSearchParams } from "expo-router"

export default function ShoppingNoBarcodeRoute() {
  const { trip } = useLocalSearchParams<{ trip?: string }>()
  if (typeof trip !== "string" || !trip)
    return <Redirect href={"/shopping" as never} />
  return <NoBarcodeScreen localTripId={trip} />
}
