import { LowStockLevelScreen } from "@/components/mobile/catalog-item/low-stock-level-screen"
import { WorkflowModalScreen } from "@/components/mobile/workflow-modal-screen"
import { useLocalSearchParams } from "expo-router"

export default function CatalogItemLowStockRoute() {
  const params = useLocalSearchParams<{
    productId?: string
    name?: string
    level?: string
  }>()
  return (
    <WorkflowModalScreen
      back
      closeLabel="Close low stock alert"
      title="Low stock alert"
    >
      <LowStockLevelScreen
        initialLevel={params.level ?? ""}
        name={params.name ?? "this item"}
        productId={params.productId ?? ""}
      />
    </WorkflowModalScreen>
  )
}
