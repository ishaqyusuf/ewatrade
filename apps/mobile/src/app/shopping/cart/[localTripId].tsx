import { CartScreen } from "@/components/mobile/shopping/trip/cart-screen"
import { Redirect, useLocalSearchParams } from "expo-router"

export default function ShoppingCartRoute() {
  const { localTripId } = useLocalSearchParams<{ localTripId?: string }>()
  if (typeof localTripId !== "string" || !localTripId)
    return <Redirect href={"/shopping" as never} />
  return <CartScreen key={localTripId} localTripId={localTripId} />
}
