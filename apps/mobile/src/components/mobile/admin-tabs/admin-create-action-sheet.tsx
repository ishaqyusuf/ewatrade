import { ListCard, StatusPill } from "@/components/mobile/green-till/kit"
import { Icon } from "@/components/ui/icon"
import { Modal, type useModal } from "@/components/ui/modal"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useAuthContext } from "@/hooks/use-auth"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { BottomSheetScrollView } from "@gorhom/bottom-sheet"
import { useRouter } from "expo-router"

import {
  type AdminCreateAction,
  buildAdminCreateActions,
} from "@/lib/admin-create-actions"
import { cn } from "@/lib/utils"
import type { MobileWorkspaceFeatureAvailability } from "@/lib/workspace-feature-availability"

type AdminCreateActionSheetProps = {
  availability: MobileWorkspaceFeatureAvailability
  isOffline: boolean
  modal: ReturnType<typeof useModal>
}

export function AdminCreateActionSheet({
  availability,
  isOffline,
  modal,
}: AdminCreateActionSheetProps) {
  const router = useRouter()
  const auth = useAuthContext()
  const actions = buildAdminCreateActions(availability, isOffline, auth.profile)

  function openRoute(route: string) {
    modal.dismiss()
    requestAnimationFrame(() => router.push(route as never))
  }

  // Sized to its content so every choice shows without scrolling; at large
  // text the Modal caps it to the screen and the list scrolls.
  return (
    <Modal
      accessibilityLabel="Create"
      enableDynamicSizing
      hideHeader
      ref={modal.ref}
    >
      <BottomSheetScrollView showsVerticalScrollIndicator={false}>
        <AdminCreateActionContent
          actions={actions}
          onActionPress={(action) => openRoute(action.route)}
        />
      </BottomSheetScrollView>
    </Modal>
  )
}

export function AdminCreateActionContent({
  actions,
  onActionPress,
}: {
  actions: AdminCreateAction[]
  onActionPress: (action: AdminCreateAction) => void
}) {
  return (
    <View className="gap-3 px-[22px] pb-6">
      <Text
        accessibilityRole="header"
        className="text-[21px] font-bold tracking-[-1px] [-rn-line-height:26] text-foreground"
      >
        What are you adding?
      </Text>
      <ListCard>
        {actions.map((action) => (
          <CreateRow
            key={action.label}
            action={action}
            onPress={() => onActionPress(action)}
          />
        ))}
      </ListCard>
    </View>
  )
}

function CreateRow({
  action,
  onPress,
}: {
  action: AdminCreateAction
  onPress: () => void
}) {
  const largeTextLayout = useLargeTextLayout()
  const locked = action.disabled ? action.statusLabel : undefined
  return (
    <Pressable
      accessibilityHint={action.detail}
      accessibilityLabel={action.label}
      accessibilityRole="button"
      accessibilityState={{ disabled: action.disabled }}
      className={cn(
        "min-h-[68px] flex-row gap-3 py-3 active:bg-accent",
        largeTextLayout ? "items-start" : "items-center",
        action.disabled && !action.statusLabel && "opacity-50",
      )}
      disabled={action.disabled}
      haptic
      onPress={onPress}
    >
      <View
        className={cn(
          "size-10 items-center justify-center rounded-full bg-muted",
          largeTextLayout && "mt-0.5",
        )}
      >
        <Icon
          className={cn(
            "size-[24px]",
            locked ? "text-muted-foreground" : "text-primary",
          )}
          name={action.icon}
        />
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
        <Text
          className={cn(
            "text-base font-semibold [-rn-line-height:22]",
            locked ? "text-muted-foreground" : "text-foreground",
          )}
        >
          {action.label}
        </Text>
        <Text className="text-sm [-rn-line-height:20] text-muted-foreground">
          {action.detail}
        </Text>
        {locked && largeTextLayout ? (
          <StatusPill label={locked} tone="warn" />
        ) : null}
      </View>
      {locked ? (
        largeTextLayout ? null : (
          <StatusPill label={locked} tone="warn" />
        )
      ) : (
        <Icon
          className={cn(
            "size-[17px] text-muted-foreground",
            largeTextLayout && "mt-1",
          )}
          name="ChevronRight"
        />
      )}
    </Pressable>
  )
}
