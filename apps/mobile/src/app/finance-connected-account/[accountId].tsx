import { FinanceConnectedAccountScreen } from "@/components/mobile/finance/finance-connected-accounts"
import { WorkflowModalScreen } from "@/components/mobile/workflow-modal-screen"
import { useLocalSearchParams } from "expo-router"

export default function FinanceConnectedAccountRoute() {
  const { accountId } = useLocalSearchParams<{ accountId: string }>()
  return (
    <WorkflowModalScreen
      title="Connected account"
      closeLabel="Close connected account"
      closeHref="/finance-accounts-modal"
    >
      <FinanceConnectedAccountScreen accountId={accountId} />
    </WorkflowModalScreen>
  )
}
