import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { publicLegalUrl } from "@/lib/public-legal-url"
import { Linking } from "react-native"

/** Chat Terms state: `ready` lets the customer type (Terms are published);
 * `accepted` means an agreement is already recorded for this sender. */
export type CustomerConversationTermsState = {
  accepted: boolean
  ready: boolean
}

/** The one line above the composer that replaces the old agree card
 * (Mobile Quality Workshop 23). Sending records the agreement. */
export function CustomerConversationTermsNotice({
  error,
  paused,
  withPrivacy,
}: {
  error: string | null
  paused: boolean
  withPrivacy: boolean
}) {
  const open = (path: "terms" | "privacy") => {
    const url = publicLegalUrl(path)
    if (url) void Linking.openURL(url).catch(() => {})
  }
  return (
    <View className="gap-1 px-[18px] pb-1 pt-2">
      {paused ? (
        <Text className="text-center text-xs text-muted-foreground">
          Posting is paused until the ẸwáTrade Terms are effective. You can
          still read, report, or block this conversation.
        </Text>
      ) : (
        <Text className="text-center text-xs text-muted-foreground">
          By sending, you agree to the{" "}
          <Text
            accessibilityRole="link"
            className="text-xs font-bold text-primary underline"
            onPress={() => open("terms")}
          >
            ẸwáTrade Terms
          </Text>
          {withPrivacy ? (
            <>
              {" "}
              and{" "}
              <Text
                accessibilityRole="link"
                className="text-xs font-bold text-primary underline"
                onPress={() => open("privacy")}
              >
                Privacy Notice
              </Text>
            </>
          ) : null}
          .
        </Text>
      )}
      {error ? (
        <Text
          accessibilityRole="alert"
          className="text-center text-xs text-destructive"
        >
          {error}
        </Text>
      ) : null}
    </View>
  )
}
