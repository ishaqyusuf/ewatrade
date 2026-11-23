import { FinanceSharedExpense } from "@/components/mobile/finance/finance-screen"
import { MobileScreen } from "@/components/mobile/screen"
import { StatusBanner } from "@/components/mobile/status-banner"
import { useAttachmentEntitlement } from "@/hooks/use-attachment-entitlement"
import { useAuthContext } from "@/hooks/use-auth"
import { normalizeMobileRole } from "@/lib/mobile-roles"
import { sharedTransactionAvailability } from "@/lib/shared-document-policy"
import { useOperationalModeStore } from "@/store/operationalModeStore"
import { useCallback, useState } from "react"
import { View } from "react-native"
import {
  SharedDestinationLayout,
  type SharedDestinationProps,
  SharedTargetRow,
} from "./shared-document-destination"
import { SharedDocumentBar, SharedFileLabel } from "./shared-document-ui"

export function SharedTransactionDestination(props: SharedDestinationProps) {
  const { document, onBack, setBusy } = props
  const { profile } = useAuthContext()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  const access = useAttachmentEntitlement()
  const [recordExpense, setRecordExpense] = useState(false)
  const [saving, setSaving] = useState(false)
  const reportBusy = useCallback(
    (busy: boolean) => {
      setSaving(busy)
      setBusy(busy)
    },
    [setBusy],
  )
  const unavailable = sharedTransactionAvailability(
    document.size,
    ["OWNER", "ADMIN"].includes(normalizeMobileRole(profile?.role)),
  )
  if (recordExpense && !unavailable) {
    const returnToTypes = () => setRecordExpense(false)
    return (
      <MobileScreen scroll={false} contentClassName="gap-3 px-[18px] pt-1">
        <SharedDocumentBar
          title="Record expense"
          disabled={saving}
          onBack={returnToTypes}
        />
        <SharedFileLabel document={document} />
        <View className="-mx-[18px] flex-1">
          <FinanceSharedExpense
            {...props}
            onBack={returnToTypes}
            setBusy={reportBusy}
          />
        </View>
      </MobileScreen>
    )
  }
  const problem =
    unavailable ??
    (offline
      ? "Reconnect to record a transaction."
      : access.entitlement.status === "locked"
        ? "Receipt attachments are available on paid plans."
        : access.entitlement.status === "allowed"
          ? null
          : "Checking access to private attachments…")
  return (
    <SharedDestinationLayout
      title="Choose a transaction type"
      document={document}
      onBack={onBack}
    >
      {problem ? <StatusBanner message={problem} /> : null}
      <SharedTargetRow
        title="Expense"
        detail="Record an expense and attach the receipt."
        disabled={Boolean(problem)}
        onPress={() =>
          void access.attempt(() => setRecordExpense(true), "document")
        }
      />
    </SharedDestinationLayout>
  )
}
