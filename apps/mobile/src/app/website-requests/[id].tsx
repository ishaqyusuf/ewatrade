import { WebsiteRequestDetailScreen } from "@/components/mobile/website-requests/website-request-detail-screen"
import { WorkflowModalScreen } from "@/components/mobile/workflow-modal-screen"
import { useAuthContext } from "@/hooks/use-auth"
import { useLocalSearchParams } from "expo-router"

/** Deep-link target for website request alerts: /website-requests/<id>. */
export default function WebsiteRequestRoute() {
  const { id, kind } = useLocalSearchParams<{ id: string; kind?: string }>()
  const { profile } = useAuthContext()
  return (
    <WorkflowModalScreen
      back
      closeLabel="Close request"
      title="Website request"
    >
      <WebsiteRequestDetailScreen
        key={`${profile?.id}:${profile?.businessId}:${id}`}
        id={id ?? ""}
        kind={kind}
      />
    </WorkflowModalScreen>
  )
}
