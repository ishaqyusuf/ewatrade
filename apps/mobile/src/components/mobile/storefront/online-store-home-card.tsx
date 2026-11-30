import { AuthMethodButton } from "@/components/mobile/auth-header"
import { RowDivider, StatusPill } from "@/components/mobile/green-till/kit"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColorScheme } from "@/hooks/use-color"
import { GREEN_TILL_THEME } from "@/lib/green-till-theme"
import { cn } from "@/lib/utils"
import { useRouter } from "expo-router"
import { View as NativeView } from "react-native"
import { StoreShareButton } from "./store-link-actions"
import {
  storefrontNeedsOwner,
  storefrontStatusCopy,
  useStorefrontStatus,
} from "./storefront-status"

/**
 * Home: is the online store live, the one next step, and the link once
 * customers can visit. Two placements share one query: "top" renders while
 * a started store asks for something (publish, unpause, orders waiting),
 * "bottom" otherwise (including "set up"), so the card never shows twice.
 */
export function OnlineStoreHomeCard({
  placement,
}: {
  placement: "top" | "bottom"
}) {
  const router = useRouter()
  const { colorScheme } = useColorScheme()
  const palette = GREEN_TILL_THEME[colorScheme]
  const { owner, offline, query } = useStorefrontStatus()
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
  // One status row, one step only when there is one, and Share as a round
  // button once live (the Online store screen has Open and the address).
  return (
    <View
      className={cn(
        "rounded-[20px] bg-card shadow-sm",
        // Above today's sales it needs room below; at the bottom, above.
        placement === "top" ? "mb-4" : "mt-4",
      )}
      testID="online-store-home-card"
    >
      <View className="overflow-hidden rounded-[20px]">
        <View className="flex-row items-center gap-3 px-3.5 py-3">
          <Pressable
            accessibilityLabel={`Online store. ${copy.pill.label}. ${copy.title}. ${copy.detail ?? ""}`}
            accessibilityRole="button"
            className="min-w-0 flex-1 flex-row items-center gap-3"
            haptic
            onPress={open}
          >
            <View
              className={cn(
                "size-[40px] items-center justify-center rounded-[13px]",
                live ? "bg-accent" : "bg-muted",
              )}
            >
              <Icon
                className={cn(
                  "size-[19px]",
                  live ? "text-accent-foreground" : "text-muted-foreground",
                )}
                name="Store"
              />
            </View>
            <View className="min-w-0 flex-1 gap-0.5">
              <Text className="text-xs font-bold [-rn-line-height:18] text-muted-foreground">
                Online store
              </Text>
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
            <StoreShareButton url={status.url} />
          ) : (
            <StatusPill label={copy.pill.label} tone={copy.pill.tone} />
          )}
        </View>
        {copy.action ? (
          <View className="px-3.5 pb-3.5">
            <AuthMethodButton
              icon={status.nextAction === "set_up" ? "Store" : "Globe"}
              label={copy.action}
              tone="primary"
              onPress={open}
            />
          </View>
        ) : null}
        {waiting > 0 ? (
          <View>
            <RowDivider position="top" />
            <Pressable
              accessibilityRole="button"
              className="min-h-[56px] flex-row items-center gap-3 px-3.5 py-3"
              haptic
              onPress={() => router.push("/website-requests")}
              testID="online-store-home-requests"
            >
              <NativeView
                style={{
                  alignItems: "center",
                  backgroundColor: palette.amber,
                  borderRadius: 13,
                  height: 40,
                  justifyContent: "center",
                  width: 40,
                }}
              >
                <Icon
                  className="size-[19px]"
                  color={palette.amberForeground}
                  name="ClipboardList"
                />
              </NativeView>
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-[15px] font-bold [-rn-line-height:21] text-foreground">
                  {`${waiting} ${waiting === 1 ? "request" : "requests"} from your store waiting`}
                </Text>
                <Text className="text-xs [-rn-line-height:18] text-muted-foreground">
                  Approve, take payment and reply
                </Text>
              </View>
              <Icon
                className="size-[16px] text-muted-foreground"
                name="ChevronRight"
              />
            </Pressable>
          </View>
        ) : null}
      </View>
    </View>
  )
}
