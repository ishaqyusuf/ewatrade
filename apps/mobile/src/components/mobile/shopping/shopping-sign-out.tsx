import { ActionButton } from "@/components/mobile/action-button"
import { Icon } from "@/components/ui/icon"
import { Modal, useModal } from "@/components/ui/modal"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useAuthContext } from "@/hooks/use-auth"
import { useColors } from "@/hooks/use-color"
import { useTRPC } from "@/trpc/client"
import { BottomSheetView } from "@gorhom/bottom-sheet"
import { useQuery } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useRef } from "react"

type Next = "sign-out" | "secure" | null

/**
 * Sign-out for a Shopping runner whose only screen is Shopping home (no More
 * tab to sign out from). An unsecured guest is warned first: their access
 * lives only on this phone, so signing out ends it unless they secure it.
 */
export function ShoppingSignOutButton({
  businessName,
  waiting,
}: {
  businessName: string
  /** Trip changes and photos on this phone that haven't synced yet. */
  waiting: number
}) {
  const colors = useColors()
  const modal = useModal()
  const router = useRouter()
  const auth = useAuthContext()
  const trpc = useTRPC()
  const status = useQuery(
    trpc.shopping.secure.status.queryOptions(undefined, { retry: false }),
  )
  const guest = status.data?.guest === true && !status.data.secured
  const next = useRef<Next>(null)
  const go = (value: Next) => {
    next.current = value
    modal.dismiss()
  }
  return (
    <>
      <View className="rounded-full bg-card shadow-sm">
        <Pressable
          accessibilityLabel="Sign out"
          accessibilityRole="button"
          className="size-11 items-center justify-center rounded-full"
          haptic
          onPress={() => modal.present()}
          testID="shopping-sign-out"
        >
          <Icon
            className="size-[20px]"
            color={colors.foreground}
            name="LogOut"
          />
        </Pressable>
      </View>
      <Modal
        ref={modal.ref}
        enableDynamicSizing
        hideHeader
        onDismiss={() => {
          const value = next.current
          next.current = null
          if (value === "secure")
            router.push("/shopping-secure?from=sign-out" as never)
          if (value === "sign-out") auth.signOutLocal()
        }}
      >
        <BottomSheetView
          style={{ gap: 12, paddingBottom: 24, paddingHorizontal: 20 }}
        >
          <View
            className={
              guest
                ? "mt-2 size-12 items-center justify-center rounded-2xl bg-tint-amber"
                : "mt-2 size-12 items-center justify-center rounded-2xl bg-muted"
            }
          >
            <Icon
              className={
                guest
                  ? "size-[22px] text-tint-amber-foreground"
                  : "size-[22px] text-foreground"
              }
              name={guest ? "ShieldCheck" : "LogOut"}
            />
          </View>
          <Text
            accessibilityRole="header"
            className="text-[19px] font-extrabold tracking-[-0.4px] [-rn-line-height:24] text-foreground"
          >
            {guest ? "Your access is only on this phone" : "Sign out?"}
          </Text>
          <Text className="text-sm [-rn-line-height:21] text-muted-foreground">
            {guest
              ? `If you sign out now, you’ll need a new code from ${businessName} to shop for them again. Add an email or WhatsApp number to keep it.`
              : "You’ll need to sign in again to see your trips."}
          </Text>
          {waiting > 0 ? (
            <Text className="text-sm font-semibold [-rn-line-height:21] text-destructive">
              {`${waiting} ${waiting === 1 ? "change hasn’t" : "changes haven’t"} synced yet. Stay signed in until they do.`}
            </Text>
          ) : null}
          <View className="gap-1.5 pt-1">
            {guest ? (
              <ActionButton onPress={() => go("secure")}>
                Secure access
              </ActionButton>
            ) : null}
            <ActionButton
              testID="shopping-sign-out-confirm"
              variant="destructive"
              onPress={() => go("sign-out")}
            >
              {guest ? "Sign out anyway" : "Sign out"}
            </ActionButton>
            <ActionButton variant="ghost" onPress={() => go(null)}>
              Cancel
            </ActionButton>
          </View>
        </BottomSheetView>
      </Modal>
    </>
  )
}
