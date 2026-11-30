import { EmptyState } from "@/components/mobile/empty-state"
import {
  ListCard,
  RecordRow,
  StatusPill,
} from "@/components/mobile/green-till/kit"
import { ListSkeleton } from "@/components/mobile/loading-skeletons"
import { ageLabel } from "@/components/mobile/payment-links/payment-link-model"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Button } from "@/components/ui/button"
import type { IconKeys } from "@/components/ui/icon"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import type { GreenTillTint } from "@/lib/green-till-theme"
import { useOperationalModeStore } from "@/store/operationalModeStore"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type Href, useRouter } from "expo-router"
import { ScrollView } from "react-native"

type AlertItem = RouterOutputs["businessAlerts"]["list"]["items"][number]

const LOOK: Record<AlertItem["type"], { icon: IconKeys; tint: GreenTillTint }> =
  {
    "order.storefront_requested": { icon: "Store", tint: "mint" },
    "service.storefront_requested": { icon: "Wrench", tint: "sky" },
    "customer.storefront_replied": { icon: "MessageCircle", tint: "lilac" },
    "request.storefront_reminder": { icon: "Clock", tint: "amber" },
    "payment.storefront_reported": { icon: "Wallet", tint: "amber" },
    "inventory.low_stock": { icon: "TrendingDown", tint: "amber" },
    "inventory.out_of_stock": { icon: "TriangleAlert", tint: "rose" },
  }

/** Online store requests, replies, paid claims and stock alerts. */
export function BusinessAlertsScreen() {
  const trpc = useTRPC()
  const router = useRouter()
  const queryClient = useQueryClient()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  const list = useQuery(
    trpc.businessAlerts.list.queryOptions(
      { limit: 50 },
      { enabled: !offline, retry: false, refetchOnMount: "always" },
    ),
  )
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: trpc.businessAlerts.pathKey() })
  const markRead = useMutation(
    trpc.businessAlerts.markRead.mutationOptions({ onSettled: refresh }),
  )
  const items = list.data?.items ?? []
  const unread = list.data?.unreadCount ?? 0

  function open(item: AlertItem) {
    if (!item.read) markRead.mutate({ receiptIds: [item.id], source: "list" })
    if (item.url) router.push(item.url as Href)
  }

  return (
    <ScrollView
      className="flex-1"
      contentContainerClassName="gap-4 px-[18px] pb-12"
    >
      {offline ? (
        <StatusBanner
          icon="WifiOff"
          title="Offline"
          message="Reconnect to see new requests and stock alerts."
          tone="warning"
        />
      ) : null}
      {list.isPending && !offline ? (
        <ListSkeleton label="Loading alerts" />
      ) : null}
      {list.isError ? (
        <StatusBanner
          icon="TriangleAlert"
          title="Couldn't load alerts"
          message="Pull down or come back in a moment."
          tone="destructive"
        />
      ) : null}
      {list.isSuccess && !items.length ? (
        <EmptyState
          icon="Bell"
          title="No alerts yet"
          message="Online store requests, customer replies, payments and low stock show up here."
        />
      ) : null}
      {unread > 0 ? (
        <View className="flex-row items-center justify-between">
          <Text className="text-sm font-semibold text-muted-foreground">
            {unread} new
          </Text>
          <Button
            accessibilityLabel="Mark all alerts as read"
            disabled={markRead.isPending}
            onPress={() => markRead.mutate({ all: true, source: "list" })}
            size="sm"
            variant="ghost"
          >
            <Text>Mark all read</Text>
          </Button>
        </View>
      ) : null}
      {items.length ? (
        <ListCard>
          {items.map((item) => (
            <RecordRow
              key={item.id}
              accessibilityLabel={`${item.title}. ${item.body}`}
              avatar={LOOK[item.type]}
              meta={[item.body, ageLabel(item.occurredAt)]}
              onPress={() => open(item)}
              status={
                item.read ? undefined : <StatusPill label="New" tone="ok" />
              }
              testID={`business-alert-${item.id}`}
              title={item.title}
            />
          ))}
        </ListCard>
      ) : null}
    </ScrollView>
  )
}
