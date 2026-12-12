import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useAuthContext } from "@/hooks/use-auth"
import { getMobileRoleLabel } from "@/lib/mobile-roles"
import { isLocalSessionToken } from "@/lib/session-store"
import { useTRPC } from "@/trpc/client"
import { useQuery } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { QuietHeader, QuietRow } from "./account-privacy/quiet-settings"
import { ListCard, SectionHeader } from "./green-till/kit"
import { MobileScreen } from "./screen"
import { StatusBanner } from "./status-banner"

export const LEAVE_BUSINESS_NOTE =
  "Leaving a business and deleting your account are different. Ask the owner to remove you from a business."

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const letters = parts.length > 1 ? [parts[0], parts.at(-1)] : parts
  return letters.map((part) => part?.[0]?.toUpperCase() ?? "").join("") || "?"
}

export function AccountPrivacyScreen() {
  const router = useRouter()
  const { profile, token } = useAuthContext()
  const trpc = useTRPC()
  const request = useQuery(
    trpc.accountPrivacy.deletionRequest.queryOptions(undefined, {
      retry: false,
    }),
  )
  const deletionIntake = useQuery(
    trpc.accountPrivacy.deletionIntakeAvailability.queryOptions(undefined, {
      retry: false,
    }),
  )
  const statusError = request.error ?? deletionIntake.error
  const name = profile?.name || "Your account"
  return (
    <MobileScreen contentClassName="gap-0 px-[22px] py-2">
      <QuietHeader
        backLabel="Back"
        onBack={() => router.back()}
        title="Account"
      />
      {statusError ? (
        <StatusBanner
          title="Couldn’t load your account status"
          message={statusError.message}
          tone="destructive"
          actionLabel="Retry"
          actionDisabled={request.isFetching || deletionIntake.isFetching}
          onActionPress={() => {
            void request.refetch()
            void deletionIntake.refetch()
          }}
        />
      ) : null}
      <View className="mt-4">
        <QuietRow
          leading={
            <View className="size-10 items-center justify-center rounded-full bg-accent">
              <Text className="text-sm font-semibold text-primary">
                {initialsOf(name)}
              </Text>
            </View>
          }
          title={name}
          sub={profile?.email || "Signed-in account"}
          value={profile?.role ? getMobileRoleLabel(profile.role) : undefined}
        />
      </View>
      <View>
        <SectionHeader title="Connected" />
        <ListCard>
          <QuietRow
            icon="WhatsApp"
            title="Assistant on WhatsApp"
            onPress={() => router.push("/assistant-whatsapp")}
          />
          {token && !isLocalSessionToken(token) && !token.startsWith("qas_") ? (
            <QuietRow
              icon="FileText"
              title="Your assistant data"
              sub="Download private chats and retained files"
              onPress={() => router.push("/assistant-data")}
            />
          ) : null}
        </ListCard>
      </View>
      <View>
        <SectionHeader title="Sign-in" />
        <ListCard>
          <QuietRow
            icon="Phone"
            title="Phone sign-in"
            sub="Verify your phone for WhatsApp codes"
            onPress={() => router.push("/account-phone")}
          />
        </ListCard>
      </View>
      <View className="mt-6 gap-2 border-t border-border">
        {request.data ? (
          <QuietRow
            icon="Clock"
            title="Deletion requested"
            value={request.data.status.toLowerCase().replaceAll("_", " ")}
            onPress={() => router.push("/account-privacy-delete")}
          />
        ) : (
          <QuietRow
            chevron={false}
            tone="danger"
            title="Delete account"
            onPress={() => router.push("/account-privacy-delete")}
          />
        )}
        <Text className="text-sm [-rn-line-height:20] text-muted-foreground">
          {LEAVE_BUSINESS_NOTE}
        </Text>
      </View>
    </MobileScreen>
  )
}
