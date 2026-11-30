import { Icon, type IconKeys } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useAuthContext } from "@/hooks/use-auth"
import { cn } from "@/lib/utils"
import { useState } from "react"
import { Linking, Share } from "react-native"
import { displayUrl } from "./storefront-status"

/** Open and share a live store's link; problems surface as one short line. */
function useStoreLink(url: string) {
  const { profile } = useAuthContext()
  const [problem, setProblem] = useState<string | null>(null)
  const name = profile?.businessName?.trim()
  const message = `Shop at ${name || "our store"} online: ${url}`
  return {
    problem,
    open: () => {
      setProblem(null)
      void Linking.openURL(url).catch(() =>
        setProblem("Couldn’t open your store on this phone."),
      )
    },
    share: () => {
      setProblem(null)
      void Share.share({ message, url }).catch(() =>
        setProblem("Couldn’t open sharing. Try again."),
      )
    },
  }
}

function CircleButton({
  icon,
  label,
  onPress,
  tone = "muted",
}: {
  icon: IconKeys
  label: string
  onPress: () => void
  tone?: "card" | "muted"
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      className={cn(
        "size-11 items-center justify-center rounded-full",
        tone === "card" ? "bg-card" : "bg-muted",
      )}
      haptic
      onPress={onPress}
    >
      <Icon className="size-[18px] text-foreground" name={icon} />
    </Pressable>
  )
}

function Problem({ text }: { text: string | null }) {
  return text ? (
    <Text accessibilityRole="alert" className="text-xs text-destructive">
      {text}
    </Text>
  ) : null
}

/** Home: one round Share button beside the live store's status row. */
export function StoreShareButton({ url }: { url: string }) {
  const link = useStoreLink(url)
  return (
    <View className="items-end gap-1">
      <CircleButton
        icon="Share"
        label="Share store link"
        onPress={link.share}
      />
      <Problem text={link.problem} />
    </View>
  )
}

/**
 * Online store screen: the address customers type, with Open and Share as
 * round buttons beside it instead of two full-width buttons.
 */
export function StoreAddressRow({ url }: { url: string }) {
  const link = useStoreLink(url)
  return (
    <View className="gap-1.5">
      <View className="min-h-[52px] flex-row items-center gap-2 rounded-2xl bg-muted py-1.5 pl-3.5 pr-1.5">
        <Text
          className="min-w-0 flex-1 text-sm font-bold [-rn-line-height:20] text-foreground"
          numberOfLines={2}
        >
          {displayUrl(url)}
        </Text>
        <CircleButton
          icon="Eye"
          label="Open your store"
          onPress={link.open}
          tone="card"
        />
        <CircleButton
          icon="Share"
          label="Share store link"
          onPress={link.share}
          tone="card"
        />
      </View>
      <Problem text={link.problem} />
    </View>
  )
}
