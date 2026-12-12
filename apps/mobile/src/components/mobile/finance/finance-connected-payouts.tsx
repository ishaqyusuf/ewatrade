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
import {
  FlatList,
  Keyboard,
  RefreshControl,
  ScrollView,
  View,
} from "react-native"
import { RecordRow, SectionHeader } from "../green-till/kit"
import { useWorkflowHeader } from "../workflow-modal-screen"
import { financeDisplayDate } from "./finance-display"

type Banking = RouterOutputs["connectedBanking"]
type Connection = Banking["connections"][number]
type Payout = Banking["payout"]["get"]
type PayoutAction = "approve" | "authorize" | "reconcile" | "statement"

const statusLabels: Record<Payout["status"], string> = {
  REVIEWED: "Ready for review",
  APPROVED: "Approved, waiting for submission",
  SUBMITTING: "Submitting",
  PENDING: "Pending at provider",
  AWAITING_PROVIDER_AUTHORIZATION: "Provider approval required",
  UNKNOWN: "Waiting for provider confirmation",
  SUCCEEDED_UNPOSTED: "Sent · accounting review pending",
  FAILED: "Failed",
  REVERSED_UNPOSTED: "Reversed · accounting review pending",
  BLOCKED: "Stopped before submission",
}

const payoutReadOptions = {
  retry: false,
  gcTime: 0,
  staleTime: 0,
  refetchOnMount: "always" as const,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  trpc: { abortOnUnmount: true },
}

function statusLabel(payout: Payout) {
  if (
    payout.status === "SUCCEEDED_UNPOSTED" &&
    payout.finance.principalJournalId
  )
    return payout.finance.feeNeedsReview
      ? "Sent · fee under review"
      : "Sent · recorded in Finance"
  if (
    payout.status === "REVERSED_UNPOSTED" &&
    payout.finance.principalReturnJournalId
  )
    return payout.finance.feeNeedsReview
      ? "Reversed · fee under review"
      : "Reversed · corrected in Finance"
  return payout.status === "REVIEWED" && payout.expired
    ? "Review expired"
    : statusLabels[payout.status]
}

function mayCheckProvider(status: Payout["status"]) {
  return [
    "SUBMITTING",
    "PENDING",
    "AWAITING_PROVIDER_AUTHORIZATION",
    "UNKNOWN",
    "SUCCEEDED_UNPOSTED",
  ].includes(status)
}

export function FinanceConnectedPayouts({
  connection,
  source,
  initialPayoutId,
  onBack,
}: {
  connection: Connection
  source: string
  initialPayoutId?: string
  onBack: () => void
}) {
  const trpc = useTRPC()
  const [payoutId, setPayoutId] = useState<string | null>(
    initialPayoutId ?? null,
  )
  const history = useQuery(
    trpc.connectedBanking.payout.list.queryOptions(
      { connectionId: connection.id },
      payoutReadOptions,
    ),
  )

  useWorkflowHeader({
    title: payoutId ? "Payout details" : "Payouts",
    backLabel: payoutId ? "Back to payouts" : "Back to connected account",
    onBack: payoutId ? () => setPayoutId(null) : onBack,
  })

  if (payoutId)
    return (
      <PayoutDetails
        key={payoutId}
        payoutId={payoutId}
        connection={connection}
        source={source}
        onUpdated={() => void history.refetch()}
      />
    )

  const rows =
    history.isSuccess && history.isFetchedAfterMount ? history.data : []
  return (
    <FlatList
      className="flex-1"
      contentContainerClassName="px-[22px] pb-12"
      data={rows}
      keyExtractor={(row) => row.id}
      refreshing={history.isRefetching}
      onRefresh={() => void history.refetch()}
      ListHeaderComponent={
        <View className="gap-1">
          <Text className="text-sm text-muted-foreground">{source}</Text>
          <SectionHeader title="Recent payouts" />
        </View>
      }
      ListEmptyComponent={
        history.isError ? (
          <StatusBanner
            message="Payout history is unavailable."
            tone="warning"
            actionLabel="Try again"
            onActionPress={() => void history.refetch()}
          />
        ) : !history.isFetchedAfterMount || history.isPending ? (
          <ListSkeleton count={3} label="Loading payouts" variant="ledger" />
        ) : (
          <Text className="text-sm text-muted-foreground">No payouts yet.</Text>
        )
      }
      renderItem={({ item }) => (
        <RecordRow
          stackDetails
          title={item.accountName}
          meta={[statusLabel(item), financeDisplayDate(item.createdAt)]}
          amount={formatFinanceMoney(item.amountMinor, item.currencyCode)}
          avatar={{ icon: "ArrowLeftRight", tint: "muted" }}
          onPress={() => setPayoutId(item.id)}
        />
      )}
    />
  )
}

function PayoutDetails({
  connection,
  payoutId,
  source,
  onUpdated,
}: {
  connection: Connection
  payoutId: string
  source: string
  onUpdated: () => void
}) {
  const trpc = useTRPC()
  const client = useTRPCClient()
  const detail = useQuery(
    trpc.connectedBanking.payout.get.queryOptions(
      { payoutId, connectionId: connection.id },
      payoutReadOptions,
    ),
  )
  const [pending, setPending] = useState<PayoutAction | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  const payout =
    detail.isSuccess && detail.isFetchedAfterMount ? detail.data : null
  const sameConnection =
    connection.status === "CONNECTED" &&
    payout?.connectionId === connection.id &&
    payout.connectionVersion === connection.connectionVersion
  const sameActiveSource = sameConnection && connection.readiness.payouts
  const canApprove = Boolean(
    payout?.status === "REVIEWED" &&
      !payout.expired &&
      payout.feeLimitMinor !== null &&
      sameActiveSource,
  )
  const canRetrySubmission = Boolean(
    payout?.status === "APPROVED" &&
      payout.dispatchDeadline &&
      new Date(payout.dispatchDeadline).getTime() > Date.now() &&
      sameActiveSource,
  )
  const canAuthorizeMonnify =
    sameConnection &&
    connection.readiness.payoutProviderAuthorization &&
    payout?.canAuthorizeProvider === true

  const canSyncStatement = Boolean(
    payout?.hasFinanceIntent &&
      connection.status === "CONNECTED" &&
      ((payout.status === "SUCCEEDED_UNPOSTED" &&
        (!payout.finance.principalJournalId ||
          payout.finance.feeNeedsReview)) ||
        (payout.status === "REVERSED_UNPOSTED" &&
          (!payout.finance.principalReturnJournalId ||
            payout.finance.feeNeedsReview))),
  )

  async function submit(action: PayoutAction, authorizationCode = "") {
    if (!payout || request.current || detail.isFetching) return
    if (action === "approve" && !canApprove && !canRetrySubmission) return
    if (
      action === "authorize" &&
      (!canAuthorizeMonnify || !/^\d{6}$/.test(authorizationCode))
    )
      return
    if (action === "statement" && !canSyncStatement) return
    if (
      action === "approve" &&
      payout.status === "REVIEWED" &&
      new Date(payout.expiresAt).getTime() <= Date.now()
    ) {
      setFeedback("This review expired. Start a new payout review.")
      void detail.refetch()
      return
    }
    const controller = new AbortController()
    const generation = getDataCacheGeneration()
    const current = () =>
      !controller.signal.aborted && generation === getDataCacheGeneration()
    request.current = controller
    setPending(action)
    setFeedback(null)
    try {
      if (action === "approve") {
        await client.connectedBanking.payout.approve.mutate(
          { payoutId: payout.id, reviewDigest: payout.reviewDigest },
          { signal: controller.signal },
        )
      } else if (action === "authorize") {
        await client.connectedBanking.payout.authorizeProvider.mutate(
          {
            payoutId: payout.id,
            reviewDigest: payout.reviewDigest,
            authorizationCode,
          },
          { signal: controller.signal },
        )
      } else if (action === "reconcile") {
        const result = await client.connectedBanking.payout.reconcile.mutate(
          { payoutId: payout.id },
          { signal: controller.signal },
        )
        if (current() && result.reconciliation === "SOURCE_UNAVAILABLE")
          setFeedback(
            "Reconnect the same funding account to check this payout.",
          )
        if (current() && result.reconciliation === "UNCONFIRMED")
          setFeedback("The provider has yet to confirm this payout.")
        if (current() && result.reconciliation === "NOT_DUE")
          setFeedback("The status is up to date. Try again shortly.")
      } else {
        const result = await client.connectedBanking.syncStatementPage.mutate(
          {
            connectionId: connection.id,
            connectionVersion: connection.connectionVersion,
          },
          { signal: controller.signal },
        )
        if (current()) {
          if (result.status === "BUSY")
            setFeedback("Another statement sync is running. Try again shortly.")
          if (result.status === "UNAVAILABLE")
            setFeedback("The bank statement is temporarily unavailable.")
          if (result.status === "IMPORTED" && result.hasMore)
            setFeedback("More statement pages are ready to sync.")
        }
      }
    } catch (failure) {
      if (current())
        setFeedback(
          failure instanceof Error
            ? failure.message
            : "Open the payout again for its latest status.",
        )
    } finally {
      try {
        if (current()) {
          await detail.refetch()
          if (current()) onUpdated()
        }
      } finally {
        if (request.current === controller) request.current = null
        if (current()) setPending(null)
      }
    }
  }

  if (!payout)
    return detail.isPending ||
      (detail.isFetching && !detail.isFetchedAfterMount) ? (
      <ListSkeleton count={2} label="Loading payout details" variant="ledger" />
    ) : (
      <StatusBanner
        message="This payout could not be opened."
        tone="warning"
        actionLabel="Try again"
        onActionPress={() => void detail.refetch()}
      />
    )

  const money = (minor: string) =>
    formatFinanceMoney(minor, payout.currencyCode)
  const reviewRows = [
    ["Funding account", source],
    ["Recipient", payout.accountName],
    ["Recipient bank", `${payout.bankName} · •••• ${payout.accountSuffix}`],
    ["Amount", money(payout.amountMinor)],
    [
      "Maximum fee",
      payout.feeLimitMinor === null
        ? "Awaiting an approved fee"
        : money(payout.feeLimitMinor),
    ],
    ...(payout.providerFeeMinor === null
      ? []
      : [["Provider fee", money(payout.providerFeeMinor)]]),
    ["Reference", payout.providerReference],
  ]
  return (
    <ScrollView
      className="flex-1"
      contentContainerClassName="gap-4 px-[22px] pb-12"
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          enabled={pending === null}
          refreshing={detail.isRefetching}
          onRefresh={() => {
            if (!request.current) void detail.refetch()
          }}
        />
      }
    >
      <Text className="text-base font-bold text-foreground">
        {statusLabel(payout)}
      </Text>
      <View className="gap-3 border-t border-border py-4">
        {reviewRows.map(([label, value]) => (
          <View key={label} className="gap-0.5">
            <Text className="text-sm text-muted-foreground">{label}</Text>
            <Text className="text-sm font-semibold text-foreground">
              {value}
            </Text>
          </View>
        ))}
      </View>
      {payout.status === "AWAITING_PROVIDER_AUTHORIZATION" ? (
        canAuthorizeMonnify ? (
          <MonnifyAuthorizationForm
            disabled={pending !== null || detail.isFetching}
            submitting={pending === "authorize"}
            onAuthorize={(code) => void submit("authorize", code)}
          />
        ) : (
          <StatusBanner
            message={
              payout.providerAuthorizationClaimedAt
                ? "Check Monnify for the authorization result."
                : connection.readiness.payoutProviderAuthorization &&
                    sameConnection
                  ? "Ask the original approver to check and authorize this payout."
                  : "Complete authorization with Monnify, then check the status here."
            }
          />
        )
      ) : null}
      {payout.needsReview ? (
        <StatusBanner message="This payout needs reconciliation review." />
      ) : null}
      {payout.status === "REVIEWED" && !payout.expired ? (
        <Text className="text-sm text-muted-foreground">
          {canApprove
            ? "A recent sign-in is required to approve this payout."
            : "Approval is unavailable for this review. Start a new payout review."}
        </Text>
      ) : null}
      {feedback ? <StatusBanner message={feedback} /> : null}
      {canApprove || canRetrySubmission ? (
        <ActionButton
          disabled={pending !== null || detail.isFetching}
          isLoading={pending === "approve"}
          onPress={() => void submit("approve")}
        >
          {canRetrySubmission ? "Retry submission" : "Approve and send"}
        </ActionButton>
      ) : null}
      {mayCheckProvider(payout.status) ? (
        <ActionButton
          variant="outline"
          disabled={pending !== null || detail.isFetching}
          isLoading={pending === "reconcile"}
          onPress={() => void submit("reconcile")}
        >
          Check provider status
        </ActionButton>
      ) : null}
      {canSyncStatement ? (
        <ActionButton
          variant="outline"
          disabled={pending !== null || detail.isFetching}
          isLoading={pending === "statement"}
          onPress={() => void submit("statement")}
        >
          Sync bank statement
        </ActionButton>
      ) : null}
    </ScrollView>
  )
}

function MonnifyAuthorizationForm({
  disabled,
  submitting,
  onAuthorize,
}: {
  disabled: boolean
  submitting: boolean
  onAuthorize: (code: string) => void
}) {
  const [code, setCode] = useState("")
  const valid = /^\d{6}$/.test(code)
  return (
    <View className="gap-3">
      <FormField
        label="Monnify authorization code"
        helper="Enter the six-digit code sent by Monnify."
        value={code}
        onChangeText={(value) => setCode(value.replace(/\D/g, "").slice(0, 6))}
        editable={!disabled}
        inputMode="numeric"
        autoComplete="off"
        autoCorrect={false}
        maxLength={6}
        secureTextEntry
      />
      <ActionButton
        disabled={disabled || !valid}
        isLoading={submitting}
        onPress={() => {
          if (disabled || !valid) return
          setCode("")
          Keyboard.dismiss()
          onAuthorize(code)
        }}
      >
        Authorize at Monnify
      </ActionButton>
    </View>
  )
}
