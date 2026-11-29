import { ActionButton } from "@/components/mobile/action-button"
import { ClassicOrdersFilterRow } from "@/components/mobile/appearances/classic/orders-screen"
import { recordAvatar } from "@/components/mobile/dashboard/green-till-home-model"
import { EmptyState } from "@/components/mobile/empty-state"
import {
  ListCard,
  RecordRow,
  StatusPill,
} from "@/components/mobile/green-till/kit"
import { ListSkeleton } from "@/components/mobile/loading-skeletons"
import { QueryRefreshControl } from "@/components/mobile/query-refresh-control"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useRouter } from "expo-router"
import { useState } from "react"
import { ScrollView } from "react-native"
import { useWebsiteRequestList } from "./use-website-requests"
import {
  REQUEST_FILTERS,
  REQUEST_FILTER_LABELS,
  type RequestFilter,
  money,
  requestAge,
  requestStatus,
} from "./website-requests-model"

const EMPTY: Record<RequestFilter, string> = {
  needs_action: "Nothing needs you right now.",
  awaiting_payment: "No approved requests are waiting for payment.",
  paid: "No paid requests waiting to be handed over.",
  done: "Finished, declined and withdrawn requests show here.",
}

/** Orders and service requests customers sent from the online store. */
export function WebsiteRequestsScreen({
  initialFilter,
}: {
  initialFilter?: RequestFilter
}) {
  const router = useRouter()
  const list = useWebsiteRequestList()
  const [filter, setFilter] = useState<RequestFilter>(
    initialFilter ?? "needs_action",
  )
  const counts = Object.fromEntries(
    REQUEST_FILTERS.map((value) => [
      value,
      list.rows.filter((row) => row.filter === value).length,
    ]),
  ) as Record<RequestFilter, number>
  const labels = Object.fromEntries(
    REQUEST_FILTERS.map((value) => [
      value,
      value !== "done" && counts[value] > 0
        ? `${REQUEST_FILTER_LABELS[value]} ${counts[value]}`
        : REQUEST_FILTER_LABELS[value],
    ]),
  ) as Record<RequestFilter, string>
  const rows = list.rows.filter((row) => row.filter === filter)

  return (
    <ScrollView
      contentContainerClassName="gap-4 px-[18px] pb-12 pt-2"
      refreshControl={<QueryRefreshControl />}
      testID="website-requests-screen"
    >
      <ClassicOrdersFilterRow
        active={filter}
        labels={labels}
        onChange={setFilter}
        values={REQUEST_FILTERS}
      />
      {list.offline ? (
        <EmptyState
          title="You’re offline"
          icon="WifiOff"
          message="Connect to the internet to see website requests."
        />
      ) : list.pending ? (
        <ListSkeleton count={4} label="Loading website requests" />
      ) : list.error ? (
        <View className="gap-3">
          <EmptyState
            title="Something went wrong"
            icon="TriangleAlert"
            message="Couldn’t load website requests."
          />
          <ActionButton variant="outline" onPress={() => void list.refetch()}>
            Try again
          </ActionButton>
        </View>
      ) : rows.length === 0 ? (
        <EmptyState
          title="No requests"
          icon="ClipboardList"
          message={EMPTY[filter]}
        />
      ) : (
        <ListCard>
          {rows.map((row, index) => {
            const status = requestStatus(row.lifecycle)
            const age = requestAge(row.createdAt)
            const total =
              row.totalMinor === null
                ? undefined
                : money(row.totalMinor, row.currencyCode)
            return (
              <RecordRow
                key={row.key}
                accessibilityLabel={`${row.customerName}, ${row.summary}, ${total ?? "price to set"}, ${status.label}, ${age}`}
                amount={total}
                avatar={recordAvatar(row.customerName, index)}
                meta={[row.summary, `${row.reference} · ${age}`]}
                onPress={() =>
                  router.push({
                    pathname: "/website-requests/[id]",
                    params: { id: row.id, kind: row.kind },
                  })
                }
                status={<StatusPill label={status.label} tone={status.tone} />}
                testID={`website-request-${row.reference}`}
                title={row.customerName}
              />
            )
          })}
        </ListCard>
      )}
      {list.canLoadMore && rows.length > 0 ? (
        <ActionButton variant="outline" onPress={list.loadMore}>
          Show older requests
        </ActionButton>
      ) : list.loadingMore ? (
        <Text className="text-center text-sm text-muted-foreground">
          Loading older requests…
        </Text>
      ) : null}
    </ScrollView>
  )
}
