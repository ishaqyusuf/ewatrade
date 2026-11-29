import { BusinessAlertsScreen } from "@/components/mobile/business-alerts/business-alerts-screen"
import { WorkflowModalScreen } from "@/components/mobile/workflow-modal-screen"
import { useAuthContext } from "@/hooks/use-auth"
import { stackTransitions } from "@/lib/screen-transitions"
import { Stack } from "expo-router"
import { Platform } from "react-native"
import { useReducedMotion } from "react-native-reanimated"

export default function BusinessAlertsRoute() {
  const { profile } = useAuthContext()
  const transitions = stackTransitions(Platform.OS, useReducedMotion())
  return (
    <>
      <Stack.Screen
        options={{ headerShown: false, ...transitions.fullScreenModal }}
      />
      <WorkflowModalScreen back closeLabel="Close alerts" title="Alerts">
        <BusinessAlertsScreen
          key={`${profile?.id}:${profile?.businessId}:${profile?.storeId}`}
        />
      </WorkflowModalScreen>
    </>
  )
}
