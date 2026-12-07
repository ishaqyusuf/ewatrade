import { AddItemScreen } from "@/components/mobile/shopping/trip/add-item-screen"
import { Redirect, useLocalSearchParams } from "expo-router"

export default function ShoppingAddItemRoute() {
  const { trip, photo, barcode } = useLocalSearchParams<{
    trip?: string
    photo?: string
    barcode?: string
  }>()
  if (typeof trip !== "string" || !trip || typeof photo !== "string" || !photo)
    return <Redirect href={"/shopping" as never} />
  return (
    <AddItemScreen
      barcode={typeof barcode === "string" && barcode ? barcode : null}
      localPhotoId={photo}
      localTripId={trip}
    />
  )
}
