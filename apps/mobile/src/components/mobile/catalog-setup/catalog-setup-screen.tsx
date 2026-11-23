import { MobileWorkflowChrome } from "@/components/mobile/appearances/workflow-chrome"
import type { WorkflowModalChromeProps } from "@/components/mobile/workflow-modal-screen"
import { useEffect } from "react"
import type { SimpleCatalogItemScreenProps } from "./catalog-setup-model"
import { CatalogSetupView } from "./catalog-setup-view"
import { useCatalogSetup } from "./use-catalog-setup"

export function CatalogSetupWorkflowChrome(props: WorkflowModalChromeProps) {
  return <MobileWorkflowChrome {...props} />
}

export function SimpleCatalogItemScreen(props: SimpleCatalogItemScreenProps) {
  const model = useCatalogSetup(props)
  useEffect(() => {
    props.onSaveBusyChange?.(model.isSaving)
  }, [model.isSaving, props.onSaveBusyChange])
  return <CatalogSetupView model={model} />
}
