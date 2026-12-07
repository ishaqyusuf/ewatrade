import { ActionButton } from "@/components/mobile/action-button"
import { SignupLegalChoices } from "@/components/mobile/sign-up/signup-legal-choices"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useAuthContext } from "@/hooks/use-auth"
import { getShoppingInstallationId } from "@/lib/shopping-installation"
import { useTRPC } from "@/trpc/client"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { ScrollView } from "react-native"

type AgeChoice = "UNDER_13" | "AGE_13_TO_15" | "AGE_16_TO_17" | "ADULT"

const AGE_CHOICES: Array<{ label: string; value: AgeChoice }> = [
  { label: "Under 13", value: "UNDER_13" },
  { label: "13–15", value: "AGE_13_TO_15" },
  { label: "16–17", value: "AGE_16_TO_17" },
  { label: "18 or older", value: "ADULT" },
]

/**
 * Minimal resolve-and-join step for a scanned shopping access code. The real
 * screens come from the scan-to-join Workshop pick; this only proves the link
 * → join → session path.
 */
export function ShoppingJoinScreen({
  token,
  joined,
}: {
  token: string
  joined: boolean
}) {
  const trpc = useTRPC()
  const { applyAuthenticatedSession, isAuthenticated, profile } =
    useAuthContext()
  const [age, setAge] = useState<AgeChoice | null>(null)
  const [legal, setLegal] = useState({ terms: false, privacy: false })
  const [error, setError] = useState<string | null>(null)
  const [accountJoined, setAccountJoined] = useState<string | null>(null)

  const code = useQuery(
    trpc.shopping.codes.resolve.queryOptions({ token }, { retry: false }),
  )
  const publication = useQuery(
    trpc.auth.legalPublication.queryOptions(undefined, {
      enabled: !isAuthenticated,
      retry: false,
    }),
  )
  const joinAsGuest = useMutation(
    trpc.shopping.codes.joinAsGuest.mutationOptions({
      onError: (cause) => setError(cause.message),
      onSuccess: (result) =>
        applyAuthenticatedSession(
          {
            expiresAt: new Date(result.expiresAt).toISOString(),
            token: result.token,
            profile: {
              id: result.userId,
              name: "Shopper",
              email: "",
              businessId: result.business.id,
              businessName: result.business.name,
              businessSlug: result.business.slug,
              role: "MEMBER",
              staffAccessMode: "SCOPED",
              status: "ACTIVE",
            },
          },
          `/shopping-join?token=${token}&joined=1`,
        ),
    }),
  )
  const joinAsAccount = useMutation(
    trpc.shopping.codes.joinAsAccount.mutationOptions({
      onError: (cause) => setError(cause.message),
      onSuccess: (result) => setAccountJoined(result.business.name),
    }),
  )

  const version =
    publication.data?.acceptanceRequired && publication.data.effective
      ? publication.data.version
      : null
  const legalReady =
    publication.isSuccess &&
    publication.data.signupAvailable &&
    (!version || (legal.terms && legal.privacy))

  const startAsGuest = () => {
    if (!age || age === "UNDER_13") return
    setError(null)
    joinAsGuest.mutate({
      token,
      ageBand: age,
      installationId: getShoppingInstallationId(),
      ...(version
        ? {
            legalVersion: version,
            acceptedTerms: true as const,
            acknowledgedPrivacyNotice: true as const,
          }
        : {}),
    })
  }

  const businessName =
    accountJoined ?? (joined ? profile?.businessName : null) ?? null

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-4 px-[18px] py-12"
    >
      {code.isPending ? (
        <Text className="text-sm text-muted-foreground">
          Checking the code…
        </Text>
      ) : code.isError ? (
        <>
          <Text
            accessibilityRole="header"
            className="text-2xl font-extrabold text-foreground"
          >
            This code can’t be used
          </Text>
          <Text className="text-sm text-muted-foreground">
            {code.error.message}
          </Text>
        </>
      ) : (joined && isAuthenticated) || accountJoined ? (
        <Text
          accessibilityRole="header"
          className="text-2xl font-extrabold text-foreground"
        >
          You’re shopping for {businessName ?? code.data.business.name}
        </Text>
      ) : (
        <>
          <Text
            accessibilityRole="header"
            className="text-2xl font-extrabold text-foreground"
          >
            Shop for {code.data.business.name}
          </Text>
          {isAuthenticated ? (
            <ActionButton
              isLoading={joinAsAccount.isPending}
              onPress={() => {
                setError(null)
                joinAsAccount.mutate({ token })
              }}
            >
              {`Join as ${profile?.name ?? "this account"}`}
            </ActionButton>
          ) : (
            <>
              <Text className="font-semibold text-foreground">Your age</Text>
              <View className="flex-row flex-wrap gap-2">
                {AGE_CHOICES.map((choice) => (
                  <Pressable
                    key={choice.value}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: age === choice.value }}
                    className={`min-h-11 justify-center rounded-full border px-4 ${
                      age === choice.value
                        ? "border-primary bg-primary/10"
                        : "border-border"
                    }`}
                    onPress={() => setAge(choice.value)}
                  >
                    <Text className="text-sm text-foreground">
                      {choice.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              {age === "UNDER_13" ? (
                <Text className="text-sm text-muted-foreground">
                  You need to be 13 or older to shop with EwaTrade.
                </Text>
              ) : null}
              {publication.data?.acceptanceRequired ? (
                <SignupLegalChoices
                  effective={publication.data.effective}
                  signupAvailable={publication.data.signupAvailable}
                  version={publication.data.version}
                  effectiveDate={publication.data.effectiveDate}
                  acceptedTerms={legal.terms}
                  acknowledgedPrivacyNotice={legal.privacy}
                  onAcceptedTermsChange={(terms) =>
                    setLegal((current) => ({ ...current, terms }))
                  }
                  onAcknowledgedPrivacyNoticeChange={(privacy) =>
                    setLegal((current) => ({ ...current, privacy }))
                  }
                />
              ) : null}
              <ActionButton
                disabled={!age || age === "UNDER_13" || !legalReady}
                isLoading={joinAsGuest.isPending}
                onPress={startAsGuest}
              >
                Start shopping
              </ActionButton>
            </>
          )}
          {error ? (
            <Text className="text-sm text-destructive">{error}</Text>
          ) : null}
        </>
      )}
    </ScrollView>
  )
}
