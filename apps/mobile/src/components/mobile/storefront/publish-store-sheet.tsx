import { ActionButton } from "@/components/mobile/action-button"
import { Modal, useModal } from "@/components/ui/modal"
import { Text } from "@/components/ui/text"
import { BottomSheetView } from "@gorhom/bottom-sheet"
import { useRef } from "react"

/** Floating "Publish your store?" confirmation for the Online store screen. */
export function usePublishStoreSheet() {
  return useModal()
}

export function PublishStoreSheet({
  sheet,
  changes,
  onPublish,
}: {
  sheet: ReturnType<typeof usePublishStoreSheet>
  /** The store is already live, so this publishes saved changes. */
  changes: boolean
  onPublish: () => void
}) {
  // Publish starts after the sheet has closed, so the status refresh and
  // message never race the closing animation.
  const confirmed = useRef(false)
  return (
    <Modal
      ref={sheet.ref}
      enableDynamicSizing
      snapPoints={[]}
      title={changes ? "Publish your changes?" : "Publish your store?"}
      onDismiss={() => {
        const publish = confirmed.current
        confirmed.current = false
        if (publish) onPublish()
      }}
    >
      <BottomSheetView
        style={{ gap: 16, paddingBottom: 24, paddingHorizontal: 22 }}
        testID="publish-store-sheet"
      >
        <Text className="text-base [-rn-line-height:22] text-muted-foreground">
          {changes
            ? "Customers will see your saved design straight away."
            : "Customers can visit your store as soon as it’s published."}
        </Text>
        <ActionButton
          icon="Upload"
          onPress={() => {
            confirmed.current = true
            sheet.dismiss()
          }}
        >
          {changes ? "Publish changes" : "Publish"}
        </ActionButton>
        <ActionButton onPress={sheet.dismiss} variant="outline">
          Not now
        </ActionButton>
      </BottomSheetView>
    </Modal>
  )
}
