import { ActionButton } from "@/components/mobile/action-button"
import { ListSkeleton } from "@/components/mobile/loading-skeletons"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Text } from "@/components/ui/text"
import { useAuthContext } from "@/hooks/use-auth"
import { onboardingDashboardUrl } from "@/lib/onboarding-web-client"
import { getDataCacheGeneration, useTRPC, useTRPCClient } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { useQuery } from "@tanstack/react-query"
import { type Href, useRouter } from "expo-router"
import { useEffect, useRef, useState } from "react"
import { Alert, FlatList, Linking, View } from "react-native"
import {
  ListCard,
  RecordRow,
  SectionHeader,
  StatusPill,
} from "../green-till/kit"
import { FinanceConnectedPayouts } from "./finance-connected-payouts"
import { FinanceConnectedStatements } from "./finance-connected-statements"
import { financeDisplayDate } from "./finance-display"
import { FinanceSummary } from "./finance-summary"
import { FinanceWorkspaceGate } from "./finance-workspace-gate"

type Banking = RouterOutputs["connectedBanking"]
type Connection = Banking["connections"][number]
type Activity = Extract<Banking["listTransactions"], { status: "AVAILABLE" }>

const providers = {
  KUDA: {
    name: "Kuda Business",
    source: "Main account",
    balance: "Available at Kuda",
  },
  MONNIFY: {
    name: "Monnify",
    source: "Wallet",
    balance: "Monnify wallet balance",
  },
} as const

const connectionStatus: Record<Connection["status"], string> = {
  CONNECTED: "Connected",
  DISCONNECTED: "Disconnected",
  FAILED: "Requires attention",
  PAUSED: "Paused",
  PENDING_VERIFICATION: "Checking connection",
}

function sourceLabel(connection: Connection) {
  const { source } = providers[connection.provider]
  const suffix = connection.accountNumberSuffix
  const label = suffix ? `${source} · •••• ${suffix}` : source
  return connection.environment === "TEST" ? `${label} · Test` : label
}

function amount(connection: Connection) {
  const { availableMinor, currencyCode, state } = connection.balance
  return state === "UNAVAILABLE" || availableMinor === null
    ? "—"
    : formatFinanceMoney(availableMinor, currencyCode)
}

async function openDashboardBankSetup() {
  try {
    await Linking.openURL(onboardingDashboardUrl("/finance/accounts"))
  } catch {
    Alert.alert(
      "Could not open bank setup",
      "Open Money accounts on the EwaTrade dashboard and try again.",
    )
  }
}

function useConnectedAccounts(online: boolean) {
  const trpc = useTRPC()
  const readOptions = {
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnMount: "always" as const,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    trpc: { abortOnUnmount: true },
  }
  const availability = useQuery(
    trpc.connectedBanking.availability.queryOptions(undefined, {
      ...readOptions,
      enabled: online,
    }),
  )
  const enabled =
    online &&
    availability.isSuccess &&
    availability.isFetchedAfterMount &&
    availability.data.enabled
  const accounts = useQuery(
    trpc.connectedBanking.connections.queryOptions(
      { includeDisconnected: false },
      { ...readOptions, enabled },
    ),
  )
  return { availability, enabled, accounts }
}

export function FinanceConnectedAccounts({ offline }: { offline: boolean }) {
  const router = useRouter()
  const { enabled, accounts } = useConnectedAccounts(!offline)
  if (!enabled) return null
  const rows =
    accounts.isSuccess && accounts.isFetchedAfterMount ? accounts.data : []
  return (
    <View>
      <SectionHeader title="Connected bank accounts" />
      {accounts.isError ? (
        <StatusBanner
          message="Connected accounts could not be loaded."
          tone="warning"
          actionLabel="Try again"
          onActionPress={() => void accounts.refetch()}
        />
      ) : !accounts.isFetchedAfterMount || accounts.isPending ? (
        <ListSkeleton
          count={2}
          label="Loading connected accounts"
          variant="ledger"
        />
      ) : rows.length ? (
        <ListCard>
          {rows.map((connection) => (
            <RecordRow
              key={connection.id}
              stackDetails
              title={providers[connection.provider].name}
              meta={[
                sourceLabel(connection),
                connection.balance.state === "STALE"
                  ? "Balance needs refresh"
                  : connectionStatus[connection.status],
              ]}
              amount={amount(connection)}
              avatar={{ icon: "Building2", tint: "sky" }}
              onPress={() =>
                router.push({
                  pathname: "/finance-connected-account/[accountId]",
                  params: { accountId: connection.id },
                } as Href)
              }
            />
          ))}
        </ListCard>
      ) : (
        <StatusBanner
          message="Connect Kuda Business or Monnify from Money accounts on the dashboard."
          tone="muted"
          actionLabel="Open dashboard"
          onActionPress={() => void openDashboardBankSetup()}
        />
      )}
    </View>
  )
}

export function FinanceConnectedAccountScreen({
  accountId,
  payoutId,
}: { accountId: string; payoutId?: string }) {
  const { profile } = useAuthContext()
  return (
    <FinanceWorkspaceGate requireOnline>
      {({ actorUserId, tenantId }) => (
        <AuthorizedAccount
          key={JSON.stringify([
            actorUserId,
            tenantId,
            profile?.storeId,
            accountId,
            payoutId,
          ])}
          accountId={accountId}
          payoutId={payoutId}
        />
      )}
    </FinanceWorkspaceGate>
  )
}

function AuthorizedAccount({
  accountId,
  payoutId,
}: { accountId: string; payoutId?: string }) {
  const { availability, enabled, accounts } = useConnectedAccounts(true)
  const checkingAvailability =
    availability.isPending ||
    (availability.isFetching && !availability.isFetchedAfterMount)
  const checkingAccounts =
    enabled &&
    (accounts.isPending ||
      (accounts.isFetching && !accounts.isFetchedAfterMount))
  if (checkingAvailability || checkingAccounts)
    return (
      <ListSkeleton
        count={2}
        label="Checking connected account"
        variant="ledger"
      />
    )

  const connection =
    enabled && accounts.isSuccess && accounts.isFetchedAfterMount
      ? accounts.data.find((row) => row.id === accountId)
      : undefined
  if (!connection)
    return (
      <StatusBanner
        title="Connected account unavailable"
        message="Return to Money accounts and open a current connection."
        tone="warning"
      />
    )

  return (
    <AccountActivity
      key={JSON.stringify([
        connection.id,
        connection.connectionVersion,
        connection.status,
      ])}
      connection={connection}
      initialPayoutId={payoutId}
    />
  )
}

function AccountActivity({
  connection,
  initialPayoutId,
}: { connection: Connection; initialPayoutId?: string }) {
  const client = useTRPCClient()
  const [view, setView] = useState<"activity" | "payouts" | "statements">(
    initialPayoutId ? "payouts" : "activity",
  )
  const [updated, setUpdated] = useState<Connection>()
  const [activity, setActivity] = useState<Activity | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<"balance" | "activity" | null>(null)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  const current = updated ?? connection
  const provider = providers[current.provider]
  const fetchedAt = current.balance.fetchedAt
  const stale = current.balance.state === "STALE"
  const active = current.status === "CONNECTED"

  async function read(kind: "balance" | "activity", cursor?: string) {
    if (request.current || !active) return
    const controller = new AbortController()
    const generation = getDataCacheGeneration()
    const currentRequest = () =>
      !controller.signal.aborted && getDataCacheGeneration() === generation
    const options = { signal: controller.signal }
    request.current = controller
    setPending(kind)
    setError(null)
    try {
      if (kind === "balance") {
        const result = await client.connectedBanking.refreshBalance.mutate(
          { connectionId: connection.id },
          options,
        )
        if (currentRequest()) setUpdated(result.connection)
        return
      }
      const result = await client.connectedBanking.listTransactions.mutate(
        {
          connectionId: connection.id,
          connectionVersion: connection.connectionVersion,
          cursor,
        },
        options,
      )
      if (!currentRequest()) return
      if (result.status !== "AVAILABLE") {
        setError(
          result.status === "BUSY"
            ? "Transactions are already loading. Try again shortly."
            : "Transactions are temporarily unavailable.",
        )
        return
      }
      setActivity((previous) => {
        if (!cursor || !previous) return result
        const transactions = new Map(
          previous.transactions.map((row) => [row.id, row]),
        )
        for (const row of result.transactions) transactions.set(row.id, row)
        return { ...result, transactions: [...transactions.values()] }
      })
    } catch {
      if (currentRequest()) {
        setUpdated(undefined)
        setActivity(null)
        setError(
          "The account could not be read. Check the connection and try again.",
        )
      }
    } finally {
      if (request.current === controller) request.current = null
      if (currentRequest()) setPending(null)
    }
  }

  const source = `${provider.name} · ${sourceLabel(current)}`
  if (view === "payouts")
    return (
      <FinanceConnectedPayouts
        connection={connection}
        source={source}
        initialPayoutId={initialPayoutId}
        onBack={() => setView("activity")}
      />
    )
  if (view === "statements" && active)
    return (
      <FinanceConnectedStatements
        connectionId={connection.id}
        connectionVersion={connection.connectionVersion}
        source={source}
        onBack={() => setView("activity")}
      />
    )

  return (
    <FlatList
      className="flex-1"
      contentContainerClassName="px-[22px] pb-12"
      data={activity?.transactions ?? []}
      keyExtractor={(item) => item.id}
      ListHeaderComponent={
        <View className="gap-3">
          <FinanceSummary
            title={provider.name}
            label={provider.balance}
            amount={amount(current)}
            sub={
              fetchedAt
                ? `${sourceLabel(current)} · Checked ${financeDisplayDate(fetchedAt, true)}`
                : `${sourceLabel(current)} · Balance unavailable`
            }
          />
          <StatusPill
            label={
              stale ? "Last known balance" : connectionStatus[current.status]
            }
            tone={stale || !active ? "warn" : "info"}
          />
          {active ? (
            <>
              <ActionButton
                variant="outline"
                disabled={pending !== null}
                isLoading={pending === "balance"}
                onPress={() => void read("balance")}
              >
                Refresh balance
              </ActionButton>
              <ActionButton
                variant="outline"
                disabled={pending !== null}
                isLoading={pending === "activity"}
                onPress={() => void read("activity")}
              >
                {activity ? "Refresh transactions" : "View transactions"}
              </ActionButton>
              <ActionButton
                variant="outline"
                disabled={pending !== null}
                onPress={() => setView("statements")}
              >
                Saved statement activity
              </ActionButton>
            </>
          ) : null}
          <ActionButton
            variant="outline"
            disabled={pending !== null}
            onPress={() => setView("payouts")}
          >
            View payouts
          </ActionButton>
          {error ? <StatusBanner message={error} tone="warning" /> : null}
          {activity ? (
            <SectionHeader title="Transactions · last 30 days" />
          ) : null}
        </View>
      }
      ListEmptyComponent={
        activity ? (
          <Text className="text-sm text-muted-foreground">
            No transactions on this page.
          </Text>
        ) : null
      }
      ListFooterComponent={
        activity?.nextCursor ? (
          <ActionButton
            variant="outline"
            disabled={pending !== null}
            onPress={() =>
              void read("activity", activity.nextCursor ?? undefined)
            }
          >
            Load more
          </ActionButton>
        ) : null
      }
      renderItem={({ item }) => (
        <RecordRow
          stackDetails
          title={item.direction === "CREDIT" ? "Money in" : "Money out"}
          meta={[
            financeDisplayDate(item.occurredAt, true),
            ...(item.narration ? [item.narration] : []),
          ]}
          amount={formatFinanceMoney(
            item.direction === "DEBIT"
              ? `-${item.amountMinor}`
              : item.amountMinor,
            current.balance.currencyCode,
          )}
          avatar={{ icon: "ArrowLeftRight", tint: "muted" }}
        />
      )}
    />
  )
}
