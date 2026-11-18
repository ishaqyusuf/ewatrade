import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useAuthContext } from "@/hooks/use-auth"
import { getMobileRoleLabel } from "@/lib/mobile-roles"
import { isLocalSessionToken } from "@/lib/session-store"
import { useTRPC } from "@/trpc/client"
import { useQuery } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import {
  QuietGroup,
  QuietHeader,
  QuietRow,
} from "./account-privacy/quiet-settings"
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
    <MobileScreen contentClassName="gap-6 px-[18px] py-2">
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
      <QuietGroup>
        <QuietRow
          leading={
            <View className="size-10 items-center justify-center rounded-full bg-tint-lilac">
              <Text className="text-sm font-extrabold text-tint-lilac-foreground">
                {initialsOf(name)}
              </Text>
            </View>
          }
          title={name}
          sub={profile?.email || "Signed-in account"}
          value={profile?.role ? getMobileRoleLabel(profile.role) : undefined}
        />
      </QuietGroup>
      <QuietGroup title="Connected">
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
      </QuietGroup>
      <QuietGroup title="Sign-in">
        <QuietRow
          icon="Phone"
          title="Phone sign-in"
          sub="Verify your phone for WhatsApp codes"
          onPress={() => router.push("/account-phone")}
        />
      </QuietGroup>
      <QuietGroup footer={LEAVE_BUSINESS_NOTE}>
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
      </QuietGroup>
    </MobileScreen>
  )
}
