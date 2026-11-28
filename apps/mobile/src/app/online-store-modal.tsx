import { WorkflowModalScreen } from "@/components/mobile"
import { OnlineStoreContent } from "@/components/mobile/storefront/online-store-content"

export default function OnlineStoreModalRoute() {
  return (
    <WorkflowModalScreen closeLabel="Close online store" title="Online store">
      <OnlineStoreContent />
    </WorkflowModalScreen>
  )
}
