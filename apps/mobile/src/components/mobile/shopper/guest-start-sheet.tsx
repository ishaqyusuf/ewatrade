import { ActionButton } from "@/components/mobile/action-button"
import { SignupLegalChoices } from "@/components/mobile/sign-up/signup-legal-choices"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { useTRPC } from "@/trpc/client"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { View } from "react-native"
import { ShopperSheet } from "./shopper-parts"
import type { AgeBand } from "./use-shopper"

type AgeChoice = AgeBand | "UNDER_13"

const AGE_CHOICES: Array<{ label: string; value: AgeChoice }> = [
  { label: "Under 13", value: "UNDER_13" },
  { label: "13–15", value: "AGE_13_TO_15" },
  { label: "16–17", value: "AGE_16_TO_17" },
  { label: "18+", value: "ADULT" },
]

export type GuestAnswers = { ageBand: AgeBand; legalVersion: string | null }

/**
 * Before the first shop on a phone nobody signed in to: the age range and,
 * when they are in force, the Terms and Privacy Notice (the server needs
 * both to start a guest shopper). A few choices, no keyboard: a sheet.
 */
export function GuestStartSheet({
  open,
  shopName,
  busy,
  error,
  onClose,
  onContinue,
}: {
  open: boolean
  shopName: string
  busy: boolean
  error: string | null
  onClose: () => void
  onContinue: (answers: GuestAnswers) => void
}) {
  const trpc = useTRPC()
  const [age, setAge] = useState<AgeChoice | null>(null)
  const [legal, setLegal] = useState({ terms: false, privacy: false })
  const publication = useQuery(
    trpc.auth.legalPublication.queryOptions(undefined, {
      enabled: open,
      retry: false,
    }),
  )
  const version =
    publication.data?.acceptanceRequired && publication.data.effective
      ? publication.data.version
      : null
  const ready =
    age !== null &&
    age !== "UNDER_13" &&
    publication.isSuccess &&
    (!version || (legal.terms && legal.privacy))
  return (
    <ShopperSheet onClose={onClose} open={open}>
      {() => (
        <View style={{ gap: 14, paddingHorizontal: 20, paddingTop: 8 }}>
          <View style={{ gap: 4 }}>
            <Text
              accessibilityRole="header"
              className="text-[20px] font-extrabold [-rn-line-height:26] text-foreground"
            >
              Before you shop
            </Text>
            <Text className="text-[15px] [-rn-line-height:21] text-muted-foreground">
              {`You'll shop at ${shopName} as a guest on this phone.`}
            </Text>
          </View>
          <View style={{ gap: 8 }}>
            <Text className="text-sm font-bold text-foreground">Your age</Text>
            <View accessibilityRole="radiogroup" className="flex-row gap-2">
              {AGE_CHOICES.map((choice) => {
                const picked = age === choice.value
                return (
                  <Pressable
                    accessibilityRole="radio"
                    accessibilityState={{ checked: picked }}
                    // Border width stays the same when picked (Android chip bug).
                    className={`min-h-11 flex-1 items-center justify-center rounded-full border px-1 ${
                      picked ? "border-primary bg-primary/10" : "border-border"
                    }`}
                    haptic="selection"
                    key={choice.value}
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
          </View>
          {publication.data?.acceptanceRequired ? (
            <SignupLegalChoices
              acceptedTerms={legal.terms}
              acknowledgedPrivacyNotice={legal.privacy}
              effective={publication.data.effective}
              effectiveDate={publication.data.effectiveDate}
              onAcceptedTermsChange={(terms) =>
                setLegal((current) => ({ ...current, terms }))
              }
              onAcknowledgedPrivacyNoticeChange={(privacy) =>
                setLegal((current) => ({ ...current, privacy }))
              }
              signupAvailable={publication.data.signupAvailable}
              version={publication.data.version}
            />
          ) : null}
          {error ? (
            <Text
              accessibilityLiveRegion="polite"
              className="text-sm [-rn-line-height:20] text-destructive"
            >
              {error}
            </Text>
          ) : null}
          <ActionButton
            disabled={!ready || busy}
            isLoading={busy}
            onPress={() => {
              if (!age || age === "UNDER_13") return
              onContinue({ ageBand: age, legalVersion: version })
            }}
            tone="gold"
          >
            {`Continue to ${shopName}`}
          </ActionButton>
        </View>
      )}
    </ShopperSheet>
  )
}
