import { LowStockLevelScreen } from "@/components/mobile/catalog-item/low-stock-level-screen"
import { WorkflowModalScreen } from "@/components/mobile/workflow-modal-screen"
import { stackTransitions } from "@/lib/screen-transitions"
import { Stack, useLocalSearchParams } from "expo-router"
import { Platform } from "react-native"
import { useReducedMotion } from "react-native-reanimated"

export default function CatalogItemLowStockRoute() {
  const params = useLocalSearchParams<{
    productId?: string
    name?: string
    level?: string
  }>()
  const transitions = stackTransitions(Platform.OS, useReducedMotion())
  return (
    <>
      <Stack.Screen
        options={{ headerShown: false, ...transitions.fullScreenModal }}
      />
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
    </>
  )
}
