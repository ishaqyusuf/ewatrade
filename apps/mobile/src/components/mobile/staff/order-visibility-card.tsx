import { ActionButton } from "@/components/mobile/action-button"
import { Modal, useModal } from "@/components/ui/modal"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useOrderVisibility } from "@/hooks/use-order-visibility"
import { BottomSheetView } from "@gorhom/bottom-sheet"
import { NudgeCard as TillNudgeCard } from "../green-till/kit"

export function OrderVisibilityCard({ review = false }: { review?: boolean }) {
  const vm = useOrderVisibility()
  const modal = useModal()
  if (!vm.canManage || !vm.storeId) return null
  if (
    review &&
    (!vm.query.data || vm.query.data.salesRepOrderVisibilityReviewedAt)
  )
    return null
  const choices = [
    { value: "OWN_SALES", label: "Only their own sales" },
    { value: "ALL_STORE_ORDERS", label: "All orders in this store" },
  ] as const
  const label = choices.find(
    (choice) => choice.value === vm.query.data?.salesRepOrderVisibility,
  )?.label
  const keep = () => vm.update.mutate({ storeId: vm.storeId })
  return (
    <>
      {!review ? (
        <TillNudgeCard
          icon="Eye"
          tint="sky"
          title="What sales reps can see"
          sub={
            vm.query.isError
              ? "Staff rules could not load"
              : vm.update.isError
                ? vm.update.error.message
                : vm.isOffline
                  ? `${label ?? "Saved rule"} · reconnect to change`
                  : (label ?? "Loading…")
          }
          actionLabel={
            vm.query.isError
              ? "Retry"
              : vm.isOffline || vm.query.isPending
                ? undefined
                : "Change"
          }
          onAction={() =>
            vm.query.isError ? void vm.query.refetch() : modal.present()
          }
        />
      ) : (
        <View className="mx-[22px] gap-3 border-y border-border py-4">
          <Text
            accessibilityRole="header"
            className="text-[21px] font-bold tracking-[-1px] [-rn-line-height:26] text-foreground"
          >
            Choose what your sales reps can see
          </Text>
          <Text className="text-sm text-muted-foreground">
            {vm.query.data?.name} · What sales reps can see
          </Text>
          {vm.query.isError ? (
            <ActionButton
              variant="outline"
              onPress={() => void vm.query.refetch()}
            >
              Try loading Staff rules again
            </ActionButton>
          ) : (
            <ActionButton
              variant="outline"
              onPress={() => modal.present()}
              disabled={vm.query.isPending || vm.isOffline}
            >
              {review
                ? "Review Staff rules"
                : (label ?? "Loading Staff rules…")}
            </ActionButton>
          )}
          {review ? (
            <ActionButton
              variant="ghost"
              onPress={keep}
              disabled={vm.update.isPending || vm.isOffline}
            >
              Keep as it is
            </ActionButton>
          ) : null}
          {vm.isOffline ? (
            <Text className="text-sm text-muted-foreground">
              Reconnect to update Staff rules.
            </Text>
          ) : null}
          {vm.update.isError ? (
            <Text
              accessibilityRole="alert"
              className="text-sm text-destructive"
            >
              {vm.update.error.message}
            </Text>
          ) : null}
        </View>
      )}
      <Modal
        ref={modal.ref}
        title="What sales reps can see"
        enableDynamicSizing
        maxDynamicContentSize={360}
      >
        <BottomSheetView className="gap-2 px-[22px] pb-6">
          {choices.map((choice) => (
            <Pressable
              key={choice.value}
              accessibilityRole="radio"
              accessibilityState={{
                checked:
                  choice.value === vm.query.data?.salesRepOrderVisibility,
                disabled: vm.update.isPending || vm.isOffline,
              }}
              disabled={vm.update.isPending || vm.isOffline}
              className="min-h-[52px] justify-center border-b border-border py-3 active:bg-accent"
              onPress={() =>
                vm.update.mutate(
                  { storeId: vm.storeId, visibility: choice.value },
                  { onSuccess: modal.dismiss },
                )
              }
            >
              <Text className="text-base text-foreground">
                {choice.value === vm.query.data?.salesRepOrderVisibility
                  ? "✓ "
                  : ""}
                {choice.label}
              </Text>
            </Pressable>
          ))}
          {vm.update.isError ? (
            <Text
              accessibilityRole="alert"
              className="text-sm text-destructive"
            >
              {vm.update.error.message}
            </Text>
          ) : null}
        </BottomSheetView>
      </Modal>
    </>
  )
}
