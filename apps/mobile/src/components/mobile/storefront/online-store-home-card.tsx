import { AuthMethodButton } from "@/components/mobile/auth-header"
import {
  ListCard,
  RecordRow,
  StatusPill,
} from "@/components/mobile/green-till/kit"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Share } from "react-native"
import {
  displayUrl,
  storefrontNeedsOwner,
  storefrontStatusCopy,
  useStorefrontStatus,
} from "./storefront-status"

/**
 * Home: is the online store live, the one next step, and the link once
 * customers can visit. Two placements share one query: "top" renders while
 * the store asks for something (set up, publish, orders waiting), "bottom"
 * otherwise, so the card never shows twice.
 */
export function OnlineStoreHomeCard({
  placement,
}: {
  placement: "top" | "bottom"
}) {
  const router = useRouter()
  const { owner, offline, query } = useStorefrontStatus()
  const [shareError, setShareError] = useState<string | null>(null)
  if (!owner) return null
  const status = query.data
  if (!status) {
    if (placement !== "bottom" || !(query.isError || offline)) return null
    return (
      <View className="mt-4 gap-3 rounded-[20px] bg-card p-3.5">
        <Text className="text-sm text-muted-foreground">
          {offline
            ? "Connect to see your online store."
            : "Couldn’t load your online store."}
        </Text>
        {offline ? null : (
          <AuthMethodButton
            label="Try again"
            onPress={() => void query.refetch()}
          />
        )}
      </View>
    )
  }
  if ((placement === "top") !== storefrontNeedsOwner(status)) return null
  const copy = storefrontStatusCopy(status)
  const live = status.state === "live"
  const waiting = status.waiting.orders + status.waiting.requests
  const open = () => router.push("/online-store-modal")
  return (
    <View className="mt-4 gap-3" testID="online-store-home-card">
      <ListCard>
        <Pressable
          accessibilityLabel={`Online store. ${copy.pill.label}. ${copy.title}. ${copy.detail ?? ""}`}
          accessibilityRole="button"
          className="-mx-3.5 flex-row items-start gap-3 px-3.5 py-3.5"
          haptic
          onPress={open}
        >
          <View className="size-[38px] items-center justify-center rounded-full bg-muted">
            <Icon className="size-[18px] text-muted-foreground" name="Store" />
          </View>
          <View className="min-w-0 flex-1 gap-0.5">
            <View className="flex-row flex-wrap items-center justify-between gap-2">
              <Text className="text-xs font-bold [-rn-line-height:18] text-muted-foreground">
                Online store
              </Text>
              <StatusPill label={copy.pill.label} tone={copy.pill.tone} />
            </View>
            <Text className="text-base font-bold [-rn-line-height:22] text-foreground">
              {copy.title}
            </Text>
            {copy.detail ? (
              <Text className="text-sm [-rn-line-height:20] text-muted-foreground">
                {copy.detail}
              </Text>
            ) : null}
          </View>
        </Pressable>
        {live ? (
          <View className="gap-3 py-3">
            <Text
              selectable
              className="text-sm font-bold text-primary"
              numberOfLines={1}
            >
              {displayUrl(status.url)}
            </Text>
            <AuthMethodButton
              icon="Share"
              label="Share store link"
              tone={copy.action ? "subtle" : "primary"}
              onPress={() => {
                setShareError(null)
                void Share.share({
                  message: status.url,
                  url: status.url,
                }).catch(() =>
                  setShareError(
                    "Couldn’t open sharing. Press and hold the link to copy it.",
                  ),
                )
              }}
            />
            {shareError ? (
              <Text
                accessibilityRole="alert"
                className="text-xs text-destructive"
              >
                {shareError}
              </Text>
            ) : null}
          </View>
        ) : null}
        {copy.action ? (
          <View className="py-3">
            <AuthMethodButton
              icon={status.nextAction === "set_up" ? "Store" : "Globe"}
              label={copy.action}
              tone="primary"
              onPress={open}
            />
          </View>
        ) : null}
        {waiting > 0 ? (
          <RecordRow
            avatar={{ icon: "ClipboardList", tint: "amber" }}
            meta="Approve, take payment and reply"
            onPress={() => router.push("/website-requests")}
            testID="online-store-home-requests"
            title={`${waiting} ${waiting === 1 ? "request" : "requests"} from your store waiting`}
          />
        ) : live ? (
          <RecordRow
            avatar={{ icon: "ClipboardList", tint: "muted" }}
            meta="Nothing waiting"
            onPress={() => router.push("/website-requests")}
            testID="online-store-home-requests"
            title="Website requests"
          />
        ) : null}
      </ListCard>
    </View>
  )
}
