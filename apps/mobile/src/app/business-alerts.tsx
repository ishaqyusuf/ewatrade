import { BusinessAlertsScreen } from "@/components/mobile/business-alerts/business-alerts-screen"
import { WorkflowModalScreen } from "@/components/mobile/workflow-modal-screen"
import { useAuthContext } from "@/hooks/use-auth"

export default function BusinessAlertsRoute() {
  const { profile } = useAuthContext()
  return (
    <WorkflowModalScreen back closeLabel="Close alerts" title="Alerts">
      <BusinessAlertsScreen
        key={`${profile?.id}:${profile?.businessId}:${profile?.storeId}`}
      />
    </WorkflowModalScreen>
  )
}
