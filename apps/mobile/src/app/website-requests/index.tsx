import {
  REQUEST_FILTERS,
  type RequestFilter,
} from "@/components/mobile/website-requests/website-requests-model"
import { WebsiteRequestsScreen } from "@/components/mobile/website-requests/website-requests-screen"
import { WorkflowModalScreen } from "@/components/mobile/workflow-modal-screen"
import { useAuthContext } from "@/hooks/use-auth"
import { useLocalSearchParams } from "expo-router"

export default function WebsiteRequestsRoute() {
  const { filter } = useLocalSearchParams<{ filter?: string }>()
  const { profile } = useAuthContext()
  const initial = REQUEST_FILTERS.includes(filter as RequestFilter)
    ? (filter as RequestFilter)
    : undefined
  return (
    <WorkflowModalScreen
      back
      closeLabel="Close website requests"
      title="Website requests"
    >
      <WebsiteRequestsScreen
        key={`${profile?.id}:${profile?.businessId}:${profile?.storeId}`}
        initialFilter={initial}
      />
    </WorkflowModalScreen>
  )
}
