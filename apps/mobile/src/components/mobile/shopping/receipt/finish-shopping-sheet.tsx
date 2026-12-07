import { ActionButton } from "@/components/mobile/action-button"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Modal, useModal } from "@/components/ui/modal"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useTRPC } from "@/trpc/client"
import { BottomSheetView } from "@gorhom/bottom-sheet"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useEffect, useState } from "react"
import { formatShoppingMoney } from "./receipt-math"

/** Receipt entry for a trip (full screen). `photo` opens the receipt camera first. */
export function shoppingReceiptHref(tripId: string, photo = true) {
  return `/shopping/receipt/${encodeURIComponent(tripId)}${photo ? "?photo=1" : ""}` as const
}

/**
 * Workshop shopping-trip 01 "Finish shopping?": a confirmation sheet over the
 * cart. Finish moves the trip to AWAITING_RECEIPT, then opens receipt entry
 * (receipt camera first). Keep shopping just closes it. The receipt route
 * also shows it when an OPEN trip arrives there, with `onFinished` set so it
 * stays on that screen.
 */
export function FinishShoppingSheet({
  open,
  onClose,
  tripId,
  itemCount,
  cartTotalMinor,
  missingCount,
  currencyCode,
  onFinished,
}: {
  open: boolean
  onClose: () => void
  /** Already on receipt entry: called instead of opening it. */
  onFinished?: () => void
  /** Server trip id; the cart must have synced first. */
  tripId: string
  itemCount: number
  cartTotalMinor: number
  missingCount: number
  currencyCode: string
}) {
  const modal = useModal()
  const router = useRouter()
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const [error, setError] = useState("")
  useEffect(() => {
    if (open) {
      setError("")
      modal.present()
    } else modal.dismiss()
  }, [open, modal.present, modal.dismiss])
  const finish = useMutation(
    trpc.shopping.trips.finish.mutationOptions({
      onError: (cause) =>
        setError(
          cause.message ||
            "The trip could not be finished. Check your connection and try again.",
        ),
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: trpc.shopping.trips.pathKey(),
        })
        if (onFinished) return onFinished()
        onClose()
        router.push(shoppingReceiptHref(tripId) as never)
      },
    }),
  )
  return (
    <Modal
      ref={modal.ref}
      enableDynamicSizing
      onDismiss={onClose}
      title="Finish shopping?"
    >
      <BottomSheetView
        style={{ gap: 14, paddingBottom: 24, paddingHorizontal: 20 }}
      >
        <Text className="text-base [-rn-line-height:22] text-muted-foreground">
          {"Next you’ll enter the prices from the receipt."}
          {missingCount > 0 ? (
            <Text className="text-base font-bold text-foreground">
              {` ${missingCount} item${missingCount > 1 ? "s" : ""} still need${missingCount > 1 ? "" : "s"} a price.`}
            </Text>
          ) : null}
        </Text>
        <View className="flex-row items-center justify-between rounded-[18px] bg-muted px-4 py-3.5">
          <Text className="text-base font-semibold text-muted-foreground">
            {`${itemCount} item${itemCount === 1 ? "" : "s"}`}
          </Text>
          <Text className="text-lg font-extrabold tabular-nums text-foreground">
            {formatShoppingMoney(cartTotalMinor, currencyCode)}
          </Text>
        </View>
        {error ? (
          <StatusBanner
            message={error}
            title="Not finished yet"
            tone="warning"
          />
        ) : null}
        <View className="gap-2">
          <ActionButton
            icon="Receipt"
            isLoading={finish.isPending}
            loadingLabel="Finishing"
            onPress={() => finish.mutate({ tripId })}
            testID="shopping-finish-confirm"
            tone="gold"
          >
            Finish shopping
          </ActionButton>
          <ActionButton
            disabled={finish.isPending}
            onPress={onClose}
            variant="ghost"
          >
            Keep shopping
          </ActionButton>
        </View>
      </BottomSheetView>
    </Modal>
  )
}
