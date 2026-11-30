import { AuthMethodButton } from "@/components/mobile/auth-header"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useAuthContext } from "@/hooks/use-auth"
import { useState } from "react"
import { Linking, Share } from "react-native"

/**
 * A live store's two link actions. The address itself never shows: Open
 * visits it, Share hands it to the system sheet (which also offers Copy).
 */
export function StoreLinkActions({
  url,
  primary,
}: {
  url: string
  /** Share is the screen's main action when nothing else is asked for. */
  primary: boolean
}) {
  const { profile } = useAuthContext()
  const [problem, setProblem] = useState<string | null>(null)
  const name = profile?.businessName?.trim()
  const message = `Shop at ${name || "our store"} online: ${url}`
  return (
    <View className="gap-2">
      <View className="flex-row gap-3">
        <View className="flex-1">
          <AuthMethodButton
            icon="Eye"
            label="Open"
            onPress={() => {
              setProblem(null)
              void Linking.openURL(url).catch(() =>
                setProblem("Couldn’t open your store on this phone."),
              )
            }}
          />
        </View>
        <View className="flex-1">
          <AuthMethodButton
            icon="Share"
            label="Share"
            tone={primary ? "primary" : "subtle"}
            onPress={() => {
              setProblem(null)
              void Share.share({ message, url }).catch(() =>
                setProblem("Couldn’t open sharing. Try again."),
              )
            }}
          />
        </View>
      </View>
      {problem ? (
        <Text accessibilityRole="alert" className="text-xs text-destructive">
          {problem}
        </Text>
      ) : null}
    </View>
  )
}
