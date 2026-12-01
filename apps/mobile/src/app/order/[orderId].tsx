import { OrderDetailScreen } from "@/components/mobile/order-detail/order-detail-screen"
import { useLocalSearchParams } from "expo-router"

export default function CommercialOrderRoute() {
  const { orderId, action } = useLocalSearchParams<{
    orderId: string
    action?: string
  }>()
  return (
    <OrderDetailScreen
      orderId={orderId ?? ""}
      initialAction={action === "refund" ? "refund" : undefined}
    />
  )
}
