import { ActionButton } from "@/components/mobile/action-button"
import { FormField } from "@/components/mobile/form-field"
import { ListSkeleton } from "@/components/mobile/loading-skeletons"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { cn } from "@/lib/utils"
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
type StatementScope = { connectionId: string; connectionVersion: number }
type StatementReview = {
  entry: StatementEntry
  purpose: string
  reviewed: boolean
}
type StatementUpdate =
  | { kind: "sync" }
  | { kind: "review"; review: StatementReview }
  | {
      kind: "match"
      entryId: string
      paymentId: string
      expectedLinkRevision: number
    }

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
  const [review, setReview] = useState<StatementReview | null>(null)
  const [matchEntryId, setMatchEntryId] = useState<string | null>(null)
  const [pending, setPending] = useState<StatementUpdate["kind"] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [imported, setImported] = useState<ImportedPage | null>(null)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  useWorkflowHeader({
    title: "Saved statement activity",
    backLabel: "Back to connected account",
    onBack: () => {
      if (pending !== "match") onBack()
    },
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
  const editing = pending !== null || review !== null || matchEntryId !== null

  function openReview(entry: StatementEntry) {
    setError(null)
    setReview({
      entry,
      purpose: entry.purpose ?? "",
      reviewed: Boolean(entry.reviewedAt),
    })
  }

  async function update(action: StatementUpdate) {
    if (request.current) return
    const controller = new AbortController()
    const generation = getDataCacheGeneration()
    const current = () =>
      !controller.signal.aborted && getDataCacheGeneration() === generation
    const options = { signal: controller.signal }
    request.current = controller
    setPending(action.kind)
    setError(null)
    try {
      if (action.kind === "match") {
        await client.connectedBanking.finance.matchStatementDebit.mutate(
          {
            ...scope,
            entryId: action.entryId,
            paymentId: action.paymentId,
            expectedLinkRevision: action.expectedLinkRevision,
          },
          options,
        )
        if (current()) {
          await statement.refetch()
          if (current()) setMatchEntryId(null)
        }
        return
      }
      if (action.kind === "review") {
        const { review } = action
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
      contentContainerClassName="px-[22px] pb-12"
      keyboardShouldPersistTaps="handled"
      data={page?.entries ?? []}
      keyExtractor={(entry) => entry.id}
      refreshing={statement.isRefetching}
      onRefresh={editing ? undefined : () => void statement.refetch()}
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
            disabled={editing}
            isLoading={pending === "sync"}
            onPress={() => void update({ kind: "sync" })}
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
          {error && !review && !matchEntryId ? (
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
              ...(item.financeMatch
                ? [
                    item.financeMatch.needsReview
                      ? "Finance match needs review"
                      : "Matched to Finance payment",
                  ]
                : []),
              ...(!item.financeMatch?.needsReview &&
              (item.evidenceConflictAt ||
                item.identityStrength === "PROVISIONAL")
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
              review?.entry.id !== item.id && matchEntryId !== item.id ? (
                <Text className="text-sm font-bold text-primary">
                  {item.purpose || item.reviewedAt ? "Edit review" : "Review"}
                </Text>
              ) : undefined
            }
            onPress={editing ? undefined : () => openReview(item)}
          />
          {matchEntryId === item.id ? (
            <StatementPaymentMatch
              scope={scope}
              entryId={item.id}
              pending={pending === "match"}
              error={error}
              onConfirm={(paymentId, expectedLinkRevision) =>
                void update({
                  kind: "match",
                  entryId: item.id,
                  paymentId,
                  expectedLinkRevision,
                })
              }
              onRefresh={() => setError(null)}
              onClose={() => {
                setMatchEntryId(null)
                setError(null)
                void statement.refetch()
              }}
            />
          ) : review?.entry.id === item.id ? (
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
                onPress={() => void update({ kind: "review", review })}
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
          ) : (
            <>
              {item.purpose ? (
                <Text className="pb-3 text-sm">{item.purpose}</Text>
              ) : null}
              {item.canMatchFinancePayment && !item.financeMatch ? (
                <ActionButton
                  className="mb-3"
                  variant="outline"
                  disabled={editing}
                  onPress={() => {
                    setError(null)
                    setMatchEntryId(item.id)
                  }}
                >
                  Match Finance payment
                </ActionButton>
              ) : null}
            </>
          )}
        </View>
      )}
      ListFooterComponent={
        cursors.length || nextCursor ? (
          <View className="gap-3 pt-3">
            {cursors.length ? (
              <ActionButton
                variant="outline"
                disabled={editing}
                onPress={() => setCursors((previous) => previous.slice(0, -1))}
              >
                Previous page
              </ActionButton>
            ) : null}
            {nextCursor ? (
              <ActionButton
                variant="outline"
                disabled={editing}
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

function StatementPaymentMatch({
  scope,
  entryId,
  pending,
  error,
  onConfirm,
  onRefresh,
  onClose,
}: {
  scope: StatementScope
  entryId: string
  pending: boolean
  error: string | null
  onConfirm: (paymentId: string, expectedLinkRevision: number) => void
  onRefresh: () => void
  onClose: () => void
}) {
  const trpc = useTRPC()
  const [paymentId, setPaymentId] = useState("")
  const [cursors, setCursors] = useState<string[]>([])
  const candidates = useQuery(
    trpc.connectedBanking.finance.statementMatchCandidates.queryOptions(
      { ...scope, entryId, cursor: cursors.at(-1) },
      {
        retry: false,
        networkMode: "always",
        gcTime: 0,
        refetchOnMount: "always",
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        trpc: { abortOnUnmount: true },
      },
    ),
  )
  const result =
    candidates.isSuccess && candidates.isFetchedAfterMount
      ? candidates.data
      : undefined
  const selected = result?.candidates.find(
    (item) => item.paymentId === paymentId,
  )
  const revision = result?.linkRevision
  const nextCursor = result?.nextCursor
  const feedback = error ?? candidates.error?.message

  return (
    <View className="gap-3 pb-3">
      {feedback ? <StatusBanner message={feedback} tone="warning" /> : null}
      {candidates.isFetching ? (
        <ListSkeleton
          count={2}
          label="Checking Finance payments"
          variant="ledger"
        />
      ) : result?.match ? (
        <Text className="text-sm">
          Matched to {result.match.description} · Entry {result.match.sequence}
        </Text>
      ) : result?.candidates.length ? (
        <View accessibilityRole="radiogroup">
          <Text className="text-sm font-bold">Choose a Finance payment</Text>
          {result.candidates.map((item) => {
            const checked = paymentId === item.paymentId
            const disabled = pending || !!error
            return (
              <Pressable
                key={item.paymentId}
                accessibilityRole="radio"
                accessibilityState={{ checked, disabled }}
                className="min-h-14 flex-row items-center gap-3 border-b border-border py-3"
                disabled={disabled}
                haptic="selection"
                onPress={() => setPaymentId(item.paymentId)}
              >
                <View
                  className={cn(
                    "size-5 rounded-full border-2 border-border",
                    checked && "border-[6px] border-primary",
                  )}
                />
                <View className="min-w-0 flex-1">
                  <Text className="text-sm font-bold">{item.description}</Text>
                  <Text className="text-sm text-muted-foreground">
                    {financeDisplayDate(item.effectiveAt)} · Entry{" "}
                    {item.sequence}
                  </Text>
                </View>
              </Pressable>
            )
          })}
        </View>
      ) : result ? (
        <Text className="text-sm text-muted-foreground">
          No eligible Finance payment found for this debit.
        </Text>
      ) : null}
      {!feedback && !result?.match && cursors.length > 0 ? (
        <ActionButton
          variant="outline"
          disabled={pending || candidates.isFetching}
          onPress={() => {
            setPaymentId("")
            setCursors((current) => current.slice(0, -1))
          }}
        >
          Previous payments
        </ActionButton>
      ) : null}
      {!feedback && nextCursor ? (
        <ActionButton
          variant="outline"
          disabled={pending || candidates.isFetching}
          onPress={() => {
            setPaymentId("")
            setCursors((current) => [...current, nextCursor])
          }}
        >
          More payments
        </ActionButton>
      ) : null}
      {result?.candidates.length &&
      typeof revision === "number" &&
      !feedback ? (
        <ActionButton
          disabled={!selected || candidates.isFetching}
          isLoading={pending}
          loadingLabel="Matching…"
          onPress={() => {
            if (selected) onConfirm(selected.paymentId, revision)
          }}
        >
          Confirm match
        </ActionButton>
      ) : null}
      {feedback ? (
        <ActionButton
          variant="outline"
          disabled={pending || candidates.isFetching}
          onPress={() => {
            setPaymentId("")
            onRefresh()
            if (cursors.length) setCursors([])
            else void candidates.refetch()
          }}
        >
          Refresh payments
        </ActionButton>
      ) : null}
      <ActionButton variant="ghost" disabled={pending} onPress={onClose}>
        {result?.match ? "Done" : "Cancel"}
      </ActionButton>
    </View>
  )
}
