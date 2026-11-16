import { ActionButton } from "@/components/mobile/action-button"
import { FormField } from "@/components/mobile/form-field"
import { ListSkeleton } from "@/components/mobile/loading-skeletons"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Text } from "@/components/ui/text"
import { getDataCacheGeneration, useTRPC, useTRPCClient } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { useQuery } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import { FlatList, View } from "react-native"
import { RecordRow, ToggleRow } from "../green-till/kit"
import { useWorkflowHeader } from "../workflow-modal-screen"
import { financeDisplayDate } from "./finance-display"

type Banking = RouterOutputs["connectedBanking"]
type StatementEntry = Banking["statementEntries"]["entries"][number]
type ImportedPage = Extract<
  Banking["syncStatementPage"],
  { status: "IMPORTED" }
>

export function FinanceConnectedStatements({
  connectionId,
  connectionVersion,
  source,
  onBack,
}: {
  connectionId: string
  connectionVersion: number
  source: string
  onBack: () => void
}) {
  const trpc = useTRPC()
  const client = useTRPCClient()
  const scope = { connectionId, connectionVersion }
  const [cursors, setCursors] = useState<string[]>([])
  const [review, setReview] = useState<{
    entry: StatementEntry
    purpose: string
    reviewed: boolean
  } | null>(null)
  const [pending, setPending] = useState<"sync" | "review" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [imported, setImported] = useState<ImportedPage | null>(null)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  useWorkflowHeader({
    title: "Saved statement activity",
    backLabel: "Back to connected account",
    onBack,
  })

  const statement = useQuery(
    trpc.connectedBanking.statementEntries.queryOptions(
      { ...scope, cursor: cursors.at(-1) },
      {
        retry: false,
        gcTime: 0,
        staleTime: 0,
        refetchOnMount: "always",
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        trpc: { abortOnUnmount: true },
      },
    ),
  )
  const page =
    statement.isSuccess && statement.isFetchedAfterMount
      ? statement.data
      : undefined
  const nextCursor = page?.nextCursor

  function openReview(entry: StatementEntry) {
    setError(null)
    setReview({
      entry,
      purpose: entry.purpose ?? "",
      reviewed: Boolean(entry.reviewedAt),
    })
  }

  async function update(kind: "sync" | "review") {
    if (request.current || (kind === "review" && !review)) return
    const controller = new AbortController()
    const generation = getDataCacheGeneration()
    const current = () =>
      !controller.signal.aborted && getDataCacheGeneration() === generation
    const options = { signal: controller.signal }
    request.current = controller
    setPending(kind)
    setError(null)
    try {
      if (kind === "review" && review) {
        await client.connectedBanking.annotateStatementEntry.mutate(
          {
            ...scope,
            entryId: review.entry.id,
            expectedUpdatedAt: review.entry.annotationUpdatedAt,
            purpose: review.purpose.trim() || null,
            reviewed: review.reviewed,
          },
          options,
        )
        if (current()) {
          setReview(null)
          await statement.refetch()
        }
        return
      }

      const result = await client.connectedBanking.syncStatementPage.mutate(
        scope,
        options,
      )
      if (!current()) return
      if (result.status !== "IMPORTED") {
        setError(
          result.status === "BUSY"
            ? "Statement activity is already syncing. Try again shortly."
            : "Statement sync is unavailable. Try again shortly.",
        )
        return
      }
      setImported(result)
      if (cursors.length) setCursors([])
      else await statement.refetch()
    } catch (failure) {
      if (current())
        setError(
          failure instanceof Error
            ? failure.message
            : "Statement activity could not be updated. Try again.",
        )
    } finally {
      if (request.current === controller) request.current = null
      if (current()) setPending(null)
    }
  }

  return (
    <FlatList
      className="flex-1"
      contentContainerClassName="px-[18px] pb-12"
      keyboardShouldPersistTaps="handled"
      data={page?.entries ?? []}
      keyExtractor={(entry) => entry.id}
      refreshing={statement.isRefetching}
      onRefresh={pending || review ? undefined : () => void statement.refetch()}
      ListHeaderComponent={
        <View className="gap-3">
          <Text className="text-sm text-muted-foreground">{source}</Text>
          {page?.completedThrough ? (
            <Text className="text-sm text-muted-foreground">
              Synced through {financeDisplayDate(page.completedThrough, true)}
            </Text>
          ) : null}
          <ActionButton
            variant="outline"
            disabled={pending !== null || review !== null}
            isLoading={pending === "sync"}
            onPress={() => void update("sync")}
          >
            {imported?.hasMore
              ? "Save next statement page"
              : "Save statement activity"}
          </ActionButton>
          {imported ? (
            <Text className="text-sm text-muted-foreground">
              {imported.imported} entries saved.
              {imported.conflicts
                ? ` ${imported.conflicts} need evidence review.`
                : ""}
            </Text>
          ) : null}
          {error && !review ? (
            <StatusBanner message={error} tone="warning" />
          ) : null}
        </View>
      }
      ListEmptyComponent={
        statement.isError ? (
          <StatusBanner
            message="Saved statement activity is unavailable."
            tone="warning"
            actionLabel="Try again"
            onActionPress={() => void statement.refetch()}
          />
        ) : !page ? (
          <ListSkeleton
            count={3}
            label="Loading saved activity"
            variant="ledger"
          />
        ) : (
          <Text className="py-3 text-sm text-muted-foreground">
            No saved statement activity yet.
          </Text>
        )
      }
      renderItem={({ item }) => (
        <View className="border-b border-border">
          <RecordRow
            stackDetails
            title={item.direction === "CREDIT" ? "Money in" : "Money out"}
            meta={[
              financeDisplayDate(item.occurredAt, true),
              ...(item.reviewedAt ? ["Reviewed"] : []),
              ...(item.evidenceConflictAt ||
              item.identityStrength === "PROVISIONAL"
                ? ["Needs evidence review"]
                : []),
            ]}
            amount={formatFinanceMoney(
              item.direction === "DEBIT"
                ? `-${item.amountMinor}`
                : item.amountMinor,
              item.currencyCode,
            )}
            avatar={{ icon: "ArrowLeftRight", tint: "muted" }}
            status={
              review?.entry.id !== item.id ? (
                <Text className="text-xs font-bold text-primary">
                  {item.purpose || item.reviewedAt ? "Edit review" : "Review"}
                </Text>
              ) : undefined
            }
            onPress={pending || review ? undefined : () => openReview(item)}
          />
          {review?.entry.id === item.id ? (
            <View className="gap-3 pb-3">
              <FormField
                label="Purpose"
                editable={pending === null}
                maxLength={200}
                value={review.purpose}
                onChangeText={(purpose) => setReview({ ...review, purpose })}
              />
              <ToggleRow
                title="Mark as reviewed"
                disabled={pending !== null}
                value={review.reviewed}
                onValueChange={(reviewed) => setReview({ ...review, reviewed })}
              />
              {error ? <StatusBanner message={error} tone="warning" /> : null}
              <ActionButton
                isLoading={pending === "review"}
                onPress={() => void update("review")}
              >
                Save review
              </ActionButton>
              <ActionButton
                variant="ghost"
                disabled={pending !== null}
                onPress={() => {
                  setReview(null)
                  setError(null)
                  if (error) void statement.refetch()
                }}
              >
                Cancel
              </ActionButton>
            </View>
          ) : item.purpose ? (
            <Text className="pb-3 text-sm">{item.purpose}</Text>
          ) : null}
        </View>
      )}
      ListFooterComponent={
        cursors.length || nextCursor ? (
          <View className="gap-3 pt-3">
            {cursors.length ? (
              <ActionButton
                variant="outline"
                disabled={pending !== null || review !== null}
                onPress={() => setCursors((previous) => previous.slice(0, -1))}
              >
                Previous page
              </ActionButton>
            ) : null}
            {nextCursor ? (
              <ActionButton
                variant="outline"
                disabled={pending !== null || review !== null}
                onPress={() =>
                  setCursors((previous) => [...previous, nextCursor])
                }
              >
                Next page
              </ActionButton>
            ) : null}
          </View>
        ) : null
      }
    />
  )
}
