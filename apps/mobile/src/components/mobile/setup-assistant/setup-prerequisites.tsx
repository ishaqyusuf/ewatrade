import { View } from "@/components/ui/view"
import { getWebUrl } from "@/lib/base-url"
import { Linking } from "react-native"
import { StatusBanner } from "../status-banner"
/** Setup blockers shown above the assistant batch. Terms are agreed at sign-up,
 * so only the Finance book can block here. */
export function SetupPrerequisites({ finance }: { finance: boolean }) {
  return (
    <View className="gap-3">
      {finance ? (
        <StatusBanner
          title="Set up Finance for opening balances"
          message="Your customers can be added first. Set up your Finance book on the dashboard, then return and refresh to record customer, cash and bank balances."
          actionLabel="Open Finance"
          onActionPress={() => void Linking.openURL(`${getWebUrl()}/finance`)}
          tone="warning"
        />
      ) : null}
    </View>
  )
}
