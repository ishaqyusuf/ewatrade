import { ListSkeleton } from "@/components/mobile/loading-skeletons"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon } from "@/components/ui/icon"
import { Skeleton } from "@/components/ui/skeleton"
import { Text } from "@/components/ui/text"
import { useColors } from "@/hooks/use-color"
import { cn } from "@/lib/utils"
import { useOperationalModeStore } from "@/store/operationalModeStore"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { accountAlertsRow } from "@ewatrade/utils/payment-alerts-view"
import { useQuery } from "@tanstack/react-query"
import { type Href, useRouter } from "expo-router"
import { useState } from "react"
import { FlatList, View } from "react-native"
import { HeroCard } from "../green-till/hero-card"
import {
  QuickActionRow,
  RecordRow,
  RowDivider,
  SectionHeader,
  StatusPill,
} from "../green-till/kit"
import {
  accountSuffix,
  spacedAccountNumber,
} from "../payment-links/payment-link-model"
import { FinanceConnectedAccounts } from "./finance-connected-accounts"
import { FinanceCommandFeedback } from "./finance-command-feedback"
import { FinanceMoneyForm } from "./finance-money-form"
import {
  type FinanceWorkspace,
  FinanceWorkspaceGate,
} from "./finance-workspace-gate"
import { PaymentPlanNotices } from "./payment-plan-notices"
import { useMobileFinanceCommand } from "./use-mobile-finance-command"

const PURPOSE_LABELS = {
  BANK: "Bank",
  CASH: "Cash",
  CLEARING: "Clearing",
} as const

type ManualBankAccount = RouterOutputs["businessBanking"]["accounts"][number]

/** Bank money accounts and the details customers see on payment links. */
function BankDetailsSection({
  accounts,
  error,
  loading,
  offline,
  onRetry,
}: {
  accounts: ManualBankAccount[] | undefined
  error: string | null
  loading: boolean
  offline: boolean
  onRetry: () => void
}) {
  const router = useRouter()
  const openDetails = (accountId?: string) =>
    router.push(
      (accountId
        ? {
            pathname: "/finance-bank-details-modal",
            params: { accountId },
          }
        : "/finance-bank-details-modal") as Href,
    )
  return (
    <View>
      <SectionHeader
        actionLabel={offline ? undefined : "Add bank account"}
        onAction={() => openDetails()}
        title="Bank details for payment links"
      />
      {error ? (
        <StatusBanner
          title="Bank details unavailable"
          message={error}
          tone="destructive"
          actionLabel="Try again"
          onActionPress={onRetry}
        />
      ) : loading ? (
        <Skeleton className="h-20 rounded-[20px]" />
      ) : !accounts?.length ? (
        <StatusBanner
          icon="Building2"
          message="Add a bank account so customers can pay by transfer through a payment link. You confirm each payment yourself."
          tone="muted"
        />
      ) : (
        <View className="overflow-hidden rounded-[20px] bg-card shadow-sm">
          {accounts.map((account, index) => {
            const ready = Boolean(
              account.bankName &&
                account.bankAccountNumber &&
                account.bankAccountHolder,
            )
            // Who hears about reported transfers, read-only. Nothing when never set up.
            const alerts = accountAlertsRow(account.paymentAlerts ?? null)
            const alertLines = alerts
              ? [
                  `Payment alerts: ${alerts.label}${alerts.names ? ` · ${alerts.names}` : ""}`,
                  ...(alerts.previous ? [alerts.previous] : []),
                ]
              : []
            return (
              <View key={account.id} className="px-3.5">
                <RecordRow
                  stackDetails
                  title={account.name}
                  meta={
                    ready
                      ? [
                          `${account.bankName} · ${spacedAccountNumber(account.bankAccountNumber ?? "")}`,
                          account.bankAccountHolder ?? "",
                          ...alertLines,
                        ]
                      : ["No bank details yet", ...alertLines]
                  }
                  avatar={{ icon: "Building2", tint: ready ? "sky" : "muted" }}
                  status={
                    account.paymentsPausedAt ? (
                      <StatusPill label="Paused" tone="muted" />
                    ) : (
                      <StatusPill
                        label={ready ? "Edit" : "Add details"}
                        tone={ready ? "info" : "warn"}
                      />
                    )
                  }
                  onPress={offline ? undefined : () => openDetails(account.id)}
                />
                {index === accounts.length - 1 ? null : <RowDivider />}
              </View>
            )
          })}
        </View>
      )}
    </View>
  )
}

export type FinanceMoneyAccount =
  RouterOutputs["finance"]["balances"]["accounts"][number]
export function isMoneyAccount(account: FinanceMoneyAccount) {
  return (
    account.kind === "ASSET" &&
    ["CASH", "BANK", "CLEARING"].includes(account.purpose)
  )
}
export function FinanceAccountsScreen() {
  return (
    <FinanceWorkspaceGate>
      {(workspace) => (
        <MoneyWorkspace
          key={`${workspace.actorUserId}:${workspace.tenantId}:${workspace.book.id}`}
          {...workspace}
        />
      )}
    </FinanceWorkspaceGate>
  )
}
function MoneyWorkspace({ book, actorUserId, tenantId }: FinanceWorkspace) {
  const offline = useOperationalModeStore((s) => s.isOfflineMode)
  const trpc = useTRPC()
  const router = useRouter()
  const balances = useQuery(
    trpc.finance.balances.queryOptions(
      { bookId: book.id },
      { retry: false, enabled: !offline },
    ),
  )
  const bankDetails = useQuery(
    trpc.businessBanking.accounts.queryOptions(
      { bookId: book.id },
      { retry: false, enabled: !offline },
    ),
  )
  const bankById = new Map(
    (bankDetails.data ?? []).map((account) => [account.id, account]),
  )
  const command = useMobileFinanceCommand({
    bookId: book.id,
    actorUserId,
    tenantId,
  })
  const [creating, setCreating] = useState(false)
  const accounts = balances.data?.accounts.filter(isMoneyAccount) ?? []
  const active = accounts.filter((a) => !a.archivedAt)
  const archivedCount = accounts.length - active.length
  const colors = useColors()
  const purposeTotals = (["CASH", "BANK", "CLEARING"] as const)
    .map((purpose) => {
      const list = accounts.filter((a) => a.purpose === purpose)
      return {
        label: PURPOSE_LABELS[purpose],
        count: list.length,
        value: formatFinanceMoney(
          list.reduce((sum, a) => sum + BigInt(a.balanceMinor), 0n).toString(),
          book.currencyCode,
        ),
      }
    })
    .filter((total) => total.count > 0)
  const canMove =
    command.ready &&
    !command.pending &&
    !offline &&
    !balances.isPending &&
    !balances.isError &&
    active.length > 0
  const feedback = (
    <FinanceCommandFeedback
      command={command}
      onRecorded={() => setCreating(false)}
      onRejected={() => setCreating(false)}
    />
  )
  if (creating)
    return (
      <FinanceMoneyForm
        book={book}
        accounts={active}
        bankDetails={bankDetails.data}
        feedback={feedback}
        command={command}
        canSubmit={command.ready && !command.pending && !offline}
        onDone={() => setCreating(false)}
        onBack={() => setCreating(false)}
      />
    )
  return (
    <FlatList
      className="flex-1"
      contentContainerClassName="px-[18px] pb-12"
      data={balances.isError ? [] : accounts}
      keyExtractor={(item) => item.id}
      refreshing={balances.isRefetching}
      onRefresh={offline ? undefined : () => void balances.refetch()}
      ListHeaderComponent={
        <View className="gap-4 pb-1">
          {feedback}
          <PaymentPlanNotices
            bookId={book.id}
            onReview={(accountId) =>
              router.push({
                pathname: "/finance-bank-details-modal",
                params: { accountId },
              } as Href)
            }
          />
          {balances.isError ? (
            <StatusBanner
              title="Balances unavailable"
              message={balances.error.message}
              tone="destructive"
              actionLabel="Try again"
              onActionPress={() => void balances.refetch()}
            />
          ) : null}
          {balances.isPending && !offline ? (
            <Skeleton className="h-48 rounded-[22px]" />
          ) : (
            <HeroCard
              label="Total recorded balance"
              pill={
                offline
                  ? { label: "Offline", tone: "offline" }
                  : { label: book.currencyCode, tone: "synced" }
              }
              amount={
                balances.data
                  ? formatFinanceMoney(
                      accounts
                        .reduce((sum, a) => sum + BigInt(a.balanceMinor), 0n)
                        .toString(),
                      book.currencyCode,
                    )
                  : "—"
              }
              sub={
                offline && balances.data
                  ? `Saved balances · as of ${new Date(balances.dataUpdatedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`
                  : `${accounts.length} account${accounts.length === 1 ? "" : "s"}${archivedCount ? ` · includes ${archivedCount} archived` : ""}`
              }
              stats={
                balances.data && purposeTotals.length > 1
                  ? purposeTotals.map(({ label, value }) => ({ label, value }))
                  : undefined
              }
            />
          )}
          {balances.data && active.length === 0 ? (
            <StatusBanner
              title="No active money accounts"
              message="Create or reactivate a money account in Finance on the dashboard before recording a movement."
              tone="muted"
            />
          ) : null}
          <QuickActionRow
            actions={[
              {
                disabled: !canMove,
                gold: true,
                icon: "ArrowLeftRight",
                label: "Move money",
                onPress: () => setCreating(true),
              },
              {
                icon: "ClipboardList",
                label: "Cash count",
                onPress: () => router.push("/finance-counts-modal" as Href),
              },
              {
                icon: "FileText",
                label: "Bank import",
                onPress: () => router.push("/finance-bank-modal" as Href),
              },
              {
                icon: "BarChart3",
                label: "Reports",
                onPress: () => router.push("/finance-reports-modal" as Href),
              },
            ]}
          />
          <BankDetailsSection
            accounts={bankDetails.data}
            error={bankDetails.isError ? bankDetails.error.message : null}
            loading={bankDetails.isPending && !offline}
            offline={offline}
            onRetry={() => void bankDetails.refetch()}
          />
          <FinanceConnectedAccounts offline={offline} />
          {accounts.length ? <SectionHeader title="Your accounts" /> : null}
        </View>
      }
      ListEmptyComponent={
        balances.isPending ? (
          <ListSkeleton count={4} label="Loading accounts" variant="ledger" />
        ) : (
          <Text className="py-5 text-muted-foreground">
            {balances.isError
              ? "Refresh to load the current balances."
              : "Create a money account in Finance on the dashboard to get started."}
          </Text>
        )
      }
      ListFooterComponent={
        <View className="mt-3 flex-row gap-2 px-0.5">
          <Icon
            className="mt-0.5 size-[14px]"
            color={colors.mutedForeground}
            name="Info"
          />
          <Text className="min-w-0 flex-1 text-xs text-muted-foreground">
            Balances are what you recorded here, not a live bank balance.
            Unposted sales and payments are excluded. Recording a movement does
            not send money.
          </Text>
        </View>
      }
      renderItem={({ item, index }) => {
        const last = index === accounts.length - 1
        const bank = bankById.get(item.id)
        const purpose = item.mobileMoney
          ? "Mobile money"
          : (PURPOSE_LABELS[item.purpose as keyof typeof PURPOSE_LABELS] ??
            "Account")
        return (
          <View
            className={cn(
              "overflow-hidden bg-card px-3.5",
              index === 0 && "rounded-t-[20px]",
              last && "rounded-b-[20px]",
              item.archivedAt && "opacity-60",
            )}
          >
            <RecordRow
              stackDetails
              title={item.name}
              meta={`${bank?.bankName && bank.bankAccountNumber ? `${bank.bankName} · ${accountSuffix(bank.bankAccountNumber)}` : purpose}${item.archivedAt ? " · Archived" : ""}`}
              amount={formatFinanceMoney(item.balanceMinor, book.currencyCode)}
              avatar={{
                icon:
                  item.purpose === "CASH"
                    ? "Wallet"
                    : item.purpose === "CLEARING"
                      ? "CreditCard"
                      : "Building2",
                tint:
                  item.purpose === "CASH"
                    ? "mint"
                    : item.purpose === "CLEARING"
                      ? "amber"
                      : "sky",
              }}
              onPress={() =>
                router.push({
                  pathname: "/finance-account/[accountId]",
                  params: { accountId: item.id },
                } as Href)
              }
            />
            {last ? null : <RowDivider />}
          </View>
        )
      }}
    />
  )
}
