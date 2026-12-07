import { ActionButton } from "@/components/mobile/action-button"
import { Icon } from "@/components/ui/icon"
import { Modal, useModal } from "@/components/ui/modal"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useTRPC } from "@/trpc/client"
import { BottomSheetView } from "@gorhom/bottom-sheet"
import { useQuery } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useEffect, useRef } from "react"

/**
 * End-of-trip reminder (Workshop scan-to-join 02): a gentle sheet after a
 * finished trip while this shopper is still a guest whose access lives only
 * on this phone. Renders nothing once they've secured access. "Secure access"
 * opens the full-screen secure-access step.
 */
export function ShoppingSecureReminderSheet({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const modal = useModal()
  const router = useRouter()
  const trpc = useTRPC()
  const status = useQuery(
    trpc.shopping.secure.status.queryOptions(undefined, {
      enabled: open,
      retry: false,
    }),
  )
  const access = useQuery(
    trpc.shopping.access.queryOptions(undefined, {
      enabled: open,
      retry: false,
    }),
  )
  const needed = status.data?.guest === true && !status.data.secured
  const visible = open && needed
  const going = useRef(false)
  useEffect(() => {
    if (visible) modal.present()
    else modal.dismiss()
  }, [visible, modal.present, modal.dismiss])
  // Nothing to remind about: hand the turn straight back.
  useEffect(() => {
    if (open && status.isSuccess && !needed) onClose()
  }, [needed, onClose, open, status.isSuccess])
  const businessName = access.data?.business.name ?? "the business"
  return (
    <Modal
      ref={modal.ref}
      enableDynamicSizing
      hideHeader
      onDismiss={() => {
        if (going.current) {
          going.current = false
          router.push("/shopping-secure?from=reminder" as never)
        }
        onClose()
      }}
    >
      <BottomSheetView
        style={{ gap: 12, paddingBottom: 24, paddingHorizontal: 20 }}
      >
        <View className="mt-2 size-12 items-center justify-center rounded-2xl bg-tint-amber">
          <Icon
            className="size-[22px] text-tint-amber-foreground"
            name="ShieldCheck"
          />
        </View>
        <Text
          accessibilityRole="header"
          className="text-[19px] font-extrabold tracking-[-0.4px] [-rn-line-height:24] text-foreground"
        >
          Keep access if you change phones
        </Text>
        <Text className="text-sm [-rn-line-height:21] text-muted-foreground">
          {`Add an email or WhatsApp number. Your trips stay with ${businessName} either way.`}
        </Text>
        <View className="gap-1.5 pt-1">
          <ActionButton
            onPress={() => {
              going.current = true
              modal.dismiss()
            }}
          >
            Secure access
          </ActionButton>
          <ActionButton variant="ghost" onPress={() => modal.dismiss()}>
            Not now
          </ActionButton>
        </View>
      </BottomSheetView>
    </Modal>
  )
}
