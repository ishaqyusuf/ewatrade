import { Icon } from "@/components/ui/icon"
import { Modal, useModal } from "@/components/ui/modal"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useQaAccelerator } from "@/hooks/use-qa-accelerator"
import {
  formatQaCount,
  groupQaProfiles,
  qaBusinessSummary,
  qaProfileDisplayName,
} from "@ewatrade/utils/qa-profiles"
import { BottomSheetScrollView } from "@gorhom/bottom-sheet"
import { useRouter } from "expo-router"
import { useEffect } from "react"
import { QaDomainOptions } from "./qa-domain-options"
import { StatusBanner } from "./status-banner"

type Qa = ReturnType<typeof useQaAccelerator>
type QaProfile = Qa["profiles"][number]

export function QaAccountChooser() {
  const qa = useQaAccelerator()
  const router = useRouter()
  if (!qa.clientEnabled) {
    return null
  }

  if (!qa.capabilityAvailable || !qa.authorization) {
    return (
      <QaFab
        accessibilityHint="Opens QA domain setup"
        accessibilityLabel="Set up QA"
        onPress={qa.openAuthorizationSheet}
      />
    )
  }

  const groups = groupQaProfiles(qa.profiles)
  return (
    <QaFab
      accessibilityHint="Shows businesses registered for the active QA Domain"
      accessibilityLabel={`Open ${groups.length} QA businesses`}
      count={qa.profilesLoading && !groups.length ? undefined : groups.length}
      onPress={() => router.push("/qa-businesses-modal")}
    />
  )
}

export function QaDomainIntro({
  qaDomain,
  onLeave,
}: { qaDomain: string; onLeave?: () => void }) {
  return (
    <View className="min-h-12 flex-row items-center justify-between gap-3 pl-5 pr-4">
      <Text className="min-w-0 flex-1 text-[14px] [-rn-line-height:20] text-muted-foreground">
        {qaDomain}
      </Text>
      <QaDomainOptions onLeave={onLeave} />
    </View>
  )
}

/** Error or first-load banner; null once profiles can be listed. */
export function qaProfilesState(qa: Qa) {
  if (qa.profileError)
    return (
      <StatusBanner
        actionLabel="Try again"
        icon="TriangleAlert"
        message={qa.profileError}
        onActionPress={() => void qa.refreshProfiles()}
        title="Businesses unavailable"
        tone="destructive"
      />
    )
  if (qa.profilesLoading && qa.profiles.length === 0)
    return (
      <StatusBanner
        icon="RefreshCw"
        message="Loading the active businesses and stores for this exact QA domain."
        title="Loading QA businesses"
        tone="primary"
      />
    )
  return null
}

export function QaProfilesEmpty({ qa }: { qa: Qa }) {
  return (
    <StatusBanner
      actionLabel="Refresh"
      icon="Building2"
      message="No active QA businesses match this domain and search."
      onActionPress={() => void qa.refreshProfiles()}
      title="No QA businesses"
      tone="primary"
    />
  )
}

export function QaBusinessRow({
  profiles,
  identifier,
  onPress,
  disabled,
}: {
  profiles: QaProfile[]
  identifier: string
  onPress: () => void
  disabled: boolean
}) {
  const first = profiles[0]
  if (!first) return null
  const summary = qaBusinessSummary(profiles)
  const accounts =
    profiles.length === 1 ? "1 account" : `${profiles.length} accounts`
  const details = [summary.type, `#${identifier}`, accounts]
    .filter(Boolean)
    .join("  ·  ")
  const counts = [
    `${formatQaCount(summary.orders)} ${summary.orders === 1 ? "order" : "orders"}`,
    `${formatQaCount(summary.items)} ${summary.items === 1 ? "item" : "items"}`,
    `${formatQaCount(summary.services)} ${summary.services === 1 ? "service" : "services"}`,
  ].join("  ·  ")
  return (
    <Pressable
      accessibilityLabel={`Accounts for ${first.business.name}`}
      accessibilityHint={`${details}. ${counts}. Services are included in catalog items. Choose an account to sign in.`}
      accessibilityRole="button"
      testID="qa-business-row"
      disabled={disabled}
      className="flex-row items-center gap-3 border-b border-border px-5 py-4 active:bg-accent"
      onPress={onPress}
      haptic
    >
      <View className="flex-1 gap-1">
        <Text className="text-[17px] [-rn-line-height:23] font-semibold text-foreground">
          {first.business.name}
        </Text>
        <Text className="text-[14px] [-rn-line-height:20] text-muted-foreground">
          {details}
        </Text>
        <Text className="text-[14px] [-rn-line-height:20] tabular-nums text-muted-foreground">
          {counts}
        </Text>
      </View>
      <Icon name="ChevronRight" className="size-4 text-muted-foreground" />
    </Pressable>
  )
}

export function QaAccountSheet({
  profiles,
  qa,
  onClose,
}: { profiles: QaProfile[]; qa: Qa; onClose: () => void }) {
  const { ref, present, dismiss } = useModal()
  const business = profiles[0]?.business
  useEffect(() => {
    if (business?.id && !qa.profileError) present()
    else dismiss()
  }, [business?.id, qa.profileError, present, dismiss])
  return (
    <Modal
      ref={ref}
      title="Choose account"
      enableDynamicSizing
      onDismiss={onClose}
    >
      <BottomSheetScrollView
        contentContainerStyle={{ paddingBottom: 24 }}
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-1 px-5 pb-4">
          <Text className="text-[17px] font-semibold text-foreground">
            {business?.name}
          </Text>
          <Text selectable className="text-[13px] text-muted-foreground">
            ID {business?.id}
          </Text>
        </View>
        {profiles.map((profile) => (
          <QaProfileRow
            key={profile.profileReference}
            profile={profile}
            qa={qa}
          />
        ))}
      </BottomSheetScrollView>
    </Modal>
  )
}

function QaProfileRow({ profile, qa }: { profile: QaProfile; qa: Qa }) {
  const opening =
    qa.isSelecting && qa.selectingProfileReference === profile.profileReference
  const person = qaProfileDisplayName(profile)
  return (
    <Pressable
      accessibilityHint={`${person}. Signs in through the ordinary app session.`}
      accessibilityLabel={`Open ${profile.business.name}, ${profile.store.name}, as ${profile.membership.role}`}
      accessibilityRole="button"
      accessibilityState={{ disabled: qa.isSelecting, busy: opening }}
      className={`min-h-[68px] flex-row items-center gap-3 border-t border-border px-5 py-3 active:bg-accent ${opening ? "bg-accent" : ""}`}
      disabled={qa.isSelecting}
      haptic
      onPress={() => qa.selectProfile(profile.profileReference)}
      transition={false}
    >
      <QaDirectoryProfile person={person} profile={profile} opening={opening} />
    </Pressable>
  )
}

function QaDirectoryProfile({
  person,
  profile,
  opening,
}: {
  person: string
  profile: QaProfile
  opening: boolean
}) {
  const initials = person
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join("")
    .toUpperCase()
  const role = profile.membership.role
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
  return (
    <>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="size-[34px] shrink-0 items-center justify-center rounded-full bg-muted"
      >
        <Text
          className="text-xs font-semibold text-foreground/80"
          maxFontSizeMultiplier={1}
        >
          {initials}
        </Text>
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="text-[16px] [-rn-line-height:22] font-medium text-foreground/80">
          {person}
        </Text>
        <Text className="text-[14px] [-rn-line-height:19] text-muted-foreground">
          {profile.store.name}
        </Text>
      </View>
      <View className="max-w-[38%] shrink-0 gap-0.5">
        <Text className="text-right text-[14px] [-rn-line-height:19] text-muted-foreground">
          {opening ? "Opening…" : role}
        </Text>
        <Text className="text-right text-[14px] [-rn-line-height:19] tabular-nums text-muted-foreground">
          {formatQaCount(profile.counts?.orders)}{" "}
          {profile.counts?.orders === 1 ? "order" : "orders"}
        </Text>
      </View>
      <Icon name="ChevronRight" className="size-[14px] text-muted-foreground" />
    </>
  )
}

/** Round floating QA button: a "QA" mark, with the business count once set up. */
function QaFab({
  accessibilityHint,
  accessibilityLabel,
  count,
  onPress,
}: {
  accessibilityHint: string
  accessibilityLabel: string
  count?: number
  onPress: () => void
}) {
  return (
    <View>
      <Pressable
        accessibilityHint={accessibilityHint}
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        className="size-14 items-center justify-center rounded-full border-[1.5px] border-primary/20 bg-card shadow-md active:bg-accent"
        haptic
        onPress={onPress}
        testID="qa-fab"
      >
        {/* The 56dp button does not grow, so its mark stops scaling at 1.3x. */}
        <Text
          maxFontSizeMultiplier={1.3}
          className="text-base font-extrabold [-rn-line-height:22] text-primary"
        >
          QA
        </Text>
      </Pressable>
      {count === undefined ? null : (
        // Outside the button, which clips its children. The count stops
        // scaling at 1.3x and the badge grows with it, so large text never
        // clips the number.
        <View
          className="absolute -right-1 -top-1 min-h-[22px] min-w-[22px] items-center justify-center rounded-full border-2 border-background bg-primary px-1"
          pointerEvents="none"
        >
          <Text
            maxFontSizeMultiplier={1.3}
            className="text-xs font-bold [-rn-line-height:16] [-rn-include-font-padding:false] [-rn-text-align-vertical:center] text-primary-foreground"
          >
            {count}
          </Text>
        </View>
      )}
    </View>
  )
}
