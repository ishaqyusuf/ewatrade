import { FinanceConnectedAccountScreen } from "@/components/mobile/finance/finance-connected-accounts"
import { WorkflowModalScreen } from "@/components/mobile/workflow-modal-screen"
import { useLocalSearchParams } from "expo-router"

export default function FinanceConnectedAccountRoute() {
  const { accountId, payoutId } = useLocalSearchParams<{
    accountId: string
    payoutId?: string
  }>()
  return (
    <WorkflowModalScreen
      title="Connected account"
      closeLabel="Close connected account"
      closeHref="/finance-accounts-modal"
    >
      <FinanceConnectedAccountScreen
        accountId={accountId}
        payoutId={payoutId}
      />
    </WorkflowModalScreen>
  )
}
