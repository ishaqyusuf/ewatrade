import {
  REQUEST_ACTION_TITLES,
  type RequestAction,
  WebsiteRequestActionScreen,
} from "@/components/mobile/website-requests/website-request-action-screen"
import { WorkflowModalScreen } from "@/components/mobile/workflow-modal-screen"
import { useLocalSearchParams } from "expo-router"

export default function WebsiteRequestActionRoute() {
  const { id, kind, action } = useLocalSearchParams<{
    id: string
    kind?: string
    action: string
  }>()
  const step = (
    action && action in REQUEST_ACTION_TITLES ? action : "ask"
  ) as RequestAction
  return (
    <WorkflowModalScreen
      back
      closeLabel="Close"
      title={REQUEST_ACTION_TITLES[step]}
    >
      <WebsiteRequestActionScreen action={step} id={id ?? ""} kind={kind} />
    </WorkflowModalScreen>
  )
}
