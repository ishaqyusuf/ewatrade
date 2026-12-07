import { ShelfPriceScreen } from "@/components/mobile/shopping/trip/shelf-price-screen"
import { Redirect, useLocalSearchParams } from "expo-router"

export default function ShoppingShelfPriceRoute() {
  const { trip, product, qty, line } = useLocalSearchParams<{
    trip?: string
    product?: string
    qty?: string
    line?: string
  }>()
  if (typeof trip !== "string" || !trip)
    return <Redirect href={"/shopping" as never} />
  const quantity = Number.parseInt(typeof qty === "string" ? qty : "", 10)
  return (
    <ShelfPriceScreen
      clientLineId={typeof line === "string" && line ? line : null}
      localTripId={trip}
      productKey={typeof product === "string" && product ? product : null}
      quantity={Number.isFinite(quantity) && quantity > 0 ? quantity : 1}
    />
  )
}
