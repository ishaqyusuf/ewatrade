import { ActionButton } from "@/components/mobile/action-button"
import { shareFinanceCsv } from "@/components/mobile/finance-reports/report-share"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Modal, useModal } from "@/components/ui/modal"
import { Text } from "@/components/ui/text"
import { Toast } from "@/components/ui/toast"
import { View } from "@/components/ui/view"
import { useTRPC } from "@/trpc/client"
import { BottomSheetView } from "@gorhom/bottom-sheet"
import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"

type ExportKind = "prices" | "mall-prices" | "products"

/**
 * Owner backup (plan decision 5): prices and products as CSV through the
 * system share sheet. A few choices, so a sheet. With a `mallId` the first
 * choice is that mall's prices.
 */
export function ShoppingExportSheet({
  open,
  onClose,
  mall,
}: {
  open: boolean
  onClose: () => void
  mall?: { id: string; name: string }
}) {
  const modal = useModal()
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState<ExportKind | null>(null)
  const [error, setError] = useState("")
  useEffect(() => {
    if (open) {
      setError("")
      modal.present()
    } else modal.dismiss()
  }, [open, modal.present, modal.dismiss])

  const run = async (kind: ExportKind) => {
    setBusy(kind)
    setError("")
    try {
      const file =
        kind === "products"
          ? await queryClient.fetchQuery(
              trpc.shopping.export.products.queryOptions(undefined, {
                staleTime: 0,
              }),
            )
          : await queryClient.fetchQuery(
              trpc.shopping.export.prices.queryOptions(
                kind === "mall-prices" && mall
                  ? { mallId: mall.id }
                  : undefined,
                { staleTime: 0 },
              ),
            )
      const message = await shareFinanceCsv(file.csv, file.filename)
      onClose()
      Toast.show(message)
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message
          ? cause.message
          : "The CSV could not be made. Try again.",
      )
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal
      enableDynamicSizing
      onDismiss={onClose}
      ref={modal.ref}
      title="Export CSV"
    >
      <BottomSheetView
        style={{ gap: 12, paddingBottom: 24, paddingHorizontal: 20 }}
      >
        <Text className="text-base [-rn-line-height:22] text-muted-foreground">
          A copy of what your runners have recorded, to keep or open in a
          spreadsheet.
        </Text>
        {error ? (
          <StatusBanner message={error} title="Not exported" tone="warning" />
        ) : null}
        <View className="gap-2">
          {mall ? (
            <ActionButton
              disabled={busy !== null}
              icon="Download"
              isLoading={busy === "mall-prices"}
              loadingLabel="Preparing CSV"
              onPress={() => void run("mall-prices")}
              testID="shopping-export-mall-prices"
              tone="gold"
            >
              {`Prices at ${mall.name}`}
            </ActionButton>
          ) : null}
          <ActionButton
            disabled={busy !== null}
            icon="Download"
            isLoading={busy === "prices"}
            loadingLabel="Preparing CSV"
            onPress={() => void run("prices")}
            testID="shopping-export-prices"
            tone={mall ? "soft" : "gold"}
          >
            Prices at every mall
          </ActionButton>
          <ActionButton
            disabled={busy !== null}
            icon="Download"
            isLoading={busy === "products"}
            loadingLabel="Preparing CSV"
            onPress={() => void run("products")}
            testID="shopping-export-products"
            tone="soft"
          >
            Products
          </ActionButton>
        </View>
      </BottomSheetView>
    </Modal>
  )
}
