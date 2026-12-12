import {
  AuthListRow,
  AuthRadio,
} from "@/components/mobile/green-till/auth-list"
import { GreenTillSetupProgress } from "@/components/mobile/green-till/auth-screen"
import {
  BUSINESS_SETUP_STEPS,
  BUSINESS_SETUP_TITLES,
} from "@/components/mobile/new-business/new-business-model"
import type {
  BusinessChoiceProps,
  BusinessProfileRowProps,
} from "@/components/mobile/new-business/new-business-presentation"
import { SearchFold } from "@/components/mobile/search-fold"
import { SetupSection } from "@/components/mobile/setup-flow"
import { SetupChoice } from "@/components/mobile/sign-up/sign-up-choice"
import { Text } from "@/components/ui/text"
import { mobileCatalogSystemCopy } from "@/lib/catalog-wording"
import { cn } from "@/lib/utils"
import { View } from "react-native"
import { SettingsScreen } from "../../settings-screen"

export const BusinessSection = SetupSection
/** `folded` hides the title card while the business type search is in use;
 * the step bar stays. */
export function BusinessHeader({
  folded = false,
  step,
}: {
  folded?: boolean
  step: number
}) {
  return (
    <View className="gap-5">
      <SearchFold folded={folded}>
        <SettingsScreen
          title={BUSINESS_SETUP_TITLES[step - 1]}
          sub="A separate workspace with its own catalog, customers, staff and reports."
        />
      </SearchFold>
      <View className="gap-2">
        <GreenTillSetupProgress
          step={step}
          total={BUSINESS_SETUP_STEPS.length}
        />
        <View className="flex-row gap-1.5">
          {BUSINESS_SETUP_STEPS.map((label, index) => (
            <View className="min-w-0 flex-1" key={label}>
              <Text
                className={cn(
                  "text-sm font-semibold",
                  index === step - 1 ? "text-primary" : "text-muted-foreground",
                )}
              >
                {label}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  )
}
export function BusinessProfileRow({
  profile,
  selected,
  disabled,
  onPress,
}: BusinessProfileRowProps) {
  return (
    <View className="border-b border-border">
      <AuthListRow
        accessibilityRole="radio"
        selected={selected}
        disabled={disabled}
        accessibilityLabel={profile.title}
        onPress={onPress}
        control={<AuthRadio selected={selected} />}
        title={profile.title}
        subtitle={mobileCatalogSystemCopy(profile.description)}
      />
    </View>
  )
}
export function BusinessChoice(props: BusinessChoiceProps) {
  return <SetupChoice {...props} />
}
