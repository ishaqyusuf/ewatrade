import { ActionButton } from "@/components/mobile/action-button"
import { BusinessLogoMark } from "@/components/mobile/business-logo/business-logo-mark"
import { SignupLegalChoices } from "@/components/mobile/sign-up/signup-legal-choices"
import { Modal, useModal } from "@/components/ui/modal"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useAuthContext } from "@/hooks/use-auth"
import { getShoppingInstallationId } from "@/lib/shopping-installation"
import { useOnboardingStore } from "@/store/onboardingStore"
import { useTRPC } from "@/trpc/client"
import { BottomSheetView } from "@gorhom/bottom-sheet"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useEffect, useRef, useState } from "react"
import { FlatLead, FlatRow, FlatRows, useFlatColors } from "./flat"
import { shoppingErrorCode } from "./shopping-errors"
import type { ResolvedShoppingCode } from "./shopping-scan-screen"

type AgeChoice = "UNDER_13" | "AGE_13_TO_15" | "AGE_16_TO_17" | "ADULT"

const AGE_CHOICES: Array<{ label: string; value: AgeChoice }> = [
  { label: "Under 13", value: "UNDER_13" },
  { label: "13–15", value: "AGE_13_TO_15" },
  { label: "16–17", value: "AGE_16_TO_17" },
  { label: "18+", value: "ADULT" },
]

export const SHOPPING_HOME = "/shopping"

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "?"
  )
}

/**
 * "Join <business>" over the frozen camera (Workshop 02). A guest picks an
 * age range (and accepts the terms when they are required), then joins with
 * a device-bound session and lands on secure access. Someone already signed
 * in joins with their account and lands in Shopping for that business.
 */
export function ShoppingJoinSheet({
  code,
  token,
  onCancel,
}: {
  code: ResolvedShoppingCode
  token: string
  onCancel: () => void
}) {
  const modal = useModal()
  const flat = useFlatColors()
  const router = useRouter()
  const trpc = useTRPC()
  const auth = useAuthContext()
  const completeOnboarding = useOnboardingStore(
    (state) => state.completeOnboarding,
  )
  const [age, setAge] = useState<AgeChoice | null>(null)
  const [legal, setLegal] = useState({ terms: false, privacy: false })
  const [error, setError] = useState<{ message: string; signIn: boolean }>()
  const leaving = useRef(false)
  const business = code.business

  useEffect(() => {
    modal.present()
  }, [modal.present])

  const publication = useQuery(
    trpc.auth.legalPublication.queryOptions(undefined, {
      enabled: !auth.isAuthenticated,
      retry: false,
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

  const fail = (cause: unknown) =>
    setError({
      message:
        cause instanceof Error ? cause.message : "Joining failed. Try again.",
      signIn: shoppingErrorCode(cause) === "ACCOUNT_EXISTS",
    })

  const joinAsGuest = useMutation(
    trpc.shopping.codes.joinAsGuest.mutationOptions({
      onError: fail,
      onSuccess: (result) => {
        leaving.current = true
        completeOnboarding(true)
        auth.applyAuthenticatedSession(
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
          "/shopping-secure?from=join",
        )
      },
    }),
  )
  const joinAsAccount = useMutation(
    trpc.shopping.codes.joinAsAccount.mutationOptions({
      onError: fail,
      onSuccess: (result) => {
        const session = auth.session
        if (!session) return
        leaving.current = true
        // Open Shopping for the business just joined.
        auth.applyAuthenticatedSession(
          {
            ...session,
            profile: {
              ...session.profile,
              businessId: result.business.id,
              businessName: result.business.name,
              businessSlug: result.business.slug,
              countryCode: undefined,
              storeId: undefined,
              storeName: undefined,
            },
          },
          SHOPPING_HOME,
        )
      },
    }),
  )
  const pending = joinAsGuest.isPending || joinAsAccount.isPending

  const join = () => {
    setError(undefined)
    if (auth.isAuthenticated) {
      joinAsAccount.mutate({ token })
      return
    }
    if (!age || age === "UNDER_13") return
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

  const canJoin = auth.isAuthenticated
    ? true
    : !!age && age !== "UNDER_13" && legalReady

  return (
    <Modal
      ref={modal.ref}
      enableDynamicSizing
      hideHeader
      onDismiss={() => {
        if (!leaving.current) onCancel()
      }}
    >
      <BottomSheetView
        style={{ gap: 14, paddingBottom: 24, paddingHorizontal: 20 }}
      >
        <View className="flex-row items-center gap-3 pt-2">
          <BusinessLogoMark
            path={business.logoPath}
            radius={14}
            size={48}
            fallback={
              <View className="size-12 items-center justify-center rounded-[14px] bg-tint-lilac">
                <Text className="text-base font-extrabold text-tint-lilac-foreground">
                  {initials(business.name)}
                </Text>
              </View>
            }
          />
          <View className="min-w-0 flex-1">
            <Text
              accessibilityRole="header"
              className="text-[20px] font-extrabold tracking-[-0.2px] [-rn-line-height:26] text-foreground"
              numberOfLines={2}
            >
              {business.name}
            </Text>
            <Text className="text-[14px] [-rn-line-height:20] text-muted-foreground">
              Shopping access
            </Text>
          </View>
        </View>
        <View
          style={{
            borderBottomColor: flat.line,
            borderBottomWidth: 1,
            borderTopColor: flat.line,
            borderTopWidth: 1,
          }}
        >
          <FlatRows>
            <FlatRow
              gutter={0}
              lead={<FlatLead icon="Check" tone="mint" />}
              minHeight={48}
              title="Pick a mall and start a trip"
            />
            <FlatRow
              gutter={0}
              lead={<FlatLead icon="Check" tone="mint" />}
              minHeight={48}
              title="Scan items and record prices"
            />
            <FlatRow
              gutter={0}
              lead={<FlatLead icon="Lock" tone="muted" />}
              minHeight={48}
              title="No sales, stock or money"
            />
          </FlatRows>
        </View>

        {auth.isAuthenticated ? null : (
          <View className="gap-2">
            <Text className="text-sm font-bold text-foreground">Your age</Text>
            <View accessibilityRole="radiogroup" className="flex-row gap-2">
              {AGE_CHOICES.map((choice) => {
                const picked = age === choice.value
                return (
                  <Pressable
                    key={choice.value}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: picked }}
                    // Border width stays the same when picked (Android chip bug).
                    className={`min-h-11 flex-1 items-center justify-center rounded-full border px-1 ${
                      picked ? "border-primary bg-primary/10" : "border-border"
                    }`}
                    haptic="selection"
                    onPress={() => setAge(choice.value)}
                  >
                    <Text
                      className={`text-[13px] font-bold ${picked ? "text-primary" : "text-foreground"}`}
                      numberOfLines={1}
                    >
                      {choice.label}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
            {age === "UNDER_13" ? (
              <Text className="text-sm text-muted-foreground">
                You need to be 13 or older to shop with ẸwáTrade.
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
          </View>
        )}

        {error ? (
          <Text
            accessibilityLiveRegion="polite"
            className="text-sm [-rn-line-height:20] text-destructive"
          >
            {error.message}
          </Text>
        ) : null}

        <View className="gap-1.5">
          {error?.signIn ? (
            <ActionButton
              tone="gold"
              onPress={() => {
                leaving.current = true
                modal.dismiss()
                router.replace("/login")
              }}
            >
              Sign in instead
            </ActionButton>
          ) : (
            <ActionButton
              tone="gold"
              disabled={!canJoin}
              isLoading={pending}
              loadingLabel="Joining"
              onPress={join}
            >
              {auth.isAuthenticated
                ? `Join as ${auth.profile?.name || "this account"}`
                : "Join and start"}
            </ActionButton>
          )}
          {pending ? null : (
            <ActionButton variant="ghost" onPress={() => modal.dismiss()}>
              Cancel
            </ActionButton>
          )}
        </View>
      </BottomSheetView>
    </Modal>
  )
}
