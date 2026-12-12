import { ActionButton } from "@/components/mobile/action-button"
import { DetailSkeleton } from "@/components/mobile/loading-skeletons"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Skeleton } from "@/components/ui/skeleton"
import { Text } from "@/components/ui/text"
import { prepareFinanceStatementRange } from "@/lib/finance-money-input"
import { useTRPC } from "@/trpc/client"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { financeCoverageGapLabel } from "@ewatrade/utils/finance-report-output"
import { useQuery } from "@tanstack/react-query"
import { type Href, useRouter } from "expo-router"
import { useEffect, useMemo, useState } from "react"
import { ScrollView, View } from "react-native"
import { ClassicOrdersFilterRow } from "../appearances/classic/orders-screen"
import { FinanceBankDateField } from "../finance/finance-bank-date-field"
import { financeDisplayDate } from "../finance/finance-display"
import { FinanceFormBody } from "../finance/finance-form-body"
import { FinanceSummary } from "../finance/finance-summary"
import {
  type FinanceWorkspace,
  FinanceWorkspaceGate,
} from "../finance/finance-workspace-gate"
import { StatusPill } from "../green-till/kit"
import { type FinanceReport, buildFinanceReportCsv } from "./report-csv"
import {
  financeReportPresets,
  financeReportRangeLabel,
  matchFinanceReportPreset,
} from "./report-date-presets"
import { ReportExportActions } from "./report-export-actions"
import {
  ReportAmount,
  ReportCaption,
  ReportLead,
  ReportNote,
  ReportRows,
} from "./report-section"

type ReportWindow = { from: Date; through: Date; revision: number }
const CASH_SOURCE_LABELS: Record<string, string> = {
  BILL_PAYMENT: "Bill payments",
  COMMERCIAL_PAYMENT: "Sale payments",
  CUSTOMER_HELD_CREDIT_REFUND: "Customer credit refunds",
  CUSTOMER_RECEIPT: "Customer receipts",
  OPENING_BALANCE: "Opening balances",
  OWNER_CONTRIBUTION: "Owner money in",
  OWNER_WITHDRAWAL: "Owner money out",
  TRANSFER: "Transfers",
}
const CASH_CATEGORY_LABELS: Record<string, string> = {
  FINANCING: "Owner financing",
  OPENING_ADJUSTMENT: "Opening import",
  OPERATING: "Operating",
  TRANSFERS_AND_CLEARING: "Transfers and clearing",
  UNCLASSIFIED: "Unclassified",
}
/** "Customer receipts" for CUSTOMER_RECEIPT; unknown kinds read as words. */
function cashSourceLabel(kind: string) {
  const known = CASH_SOURCE_LABELS[kind]
  if (known) return known
  const words = kind.replaceAll("_", " ").toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function FinanceReportsScreen() {
  return (
    <FinanceWorkspaceGate requireOnline>
      {(workspace) => (
        <ReportsWorkspace
          key={`${workspace.actorUserId}:${workspace.tenantId}:${workspace.book.id}`}
          {...workspace}
        />
      )}
    </FinanceWorkspaceGate>
  )
}
function ReportsWorkspace({ book }: FinanceWorkspace) {
  const [window, setWindow] = useState<ReportWindow>(() => ({
    ...prepareFinanceStatementRange(
      book.startsAt.toISOString().slice(0, 10),
      new Date().toISOString().slice(0, 10),
      book.startsAt,
    ),
    revision: 0,
  }))
  return (
    <ReportWindowView
      key={`${window.from.toISOString()}:${window.through.toISOString()}:${window.revision}`}
      book={book}
      window={window}
      onWindow={setWindow}
    />
  )
}
function ReportWindowView({
  book,
  window,
  onWindow,
}: {
  book: FinanceWorkspace["book"]
  window: ReportWindow
  onWindow: (value: ReportWindow) => void
}) {
  const trpc = useTRPC()
  const [editing, setEditing] = useState(false)
  const [showCoverage, setShowCoverage] = useState(false)
  const [from, setFrom] = useState(window.from.toISOString().slice(0, 10))
  const [through, setThrough] = useState(
    window.through.toISOString().slice(0, 10),
  )
  const [error, setError] = useState<string>()
  const presets = useMemo(
    () => financeReportPresets(book.startsAt),
    [book.startsAt],
  )
  const [pickedPreset, setPickedPreset] = useState<string | null>(null)
  const preset = matchFinanceReportPreset(
    presets,
    { from, through },
    pickedPreset,
  )
  const [report, setReport] = useState<FinanceReport>()
  const query = useQuery(
    trpc.finance.reports.queryOptions(
      { bookId: book.id, from: window.from, through: window.through },
      {
        retry: false,
        staleTime: 0,
        refetchOnMount: "always",
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
    ),
  )
  // Freeze only the completed mount read. Explicit refresh/date changes remount this view.
  useEffect(() => {
    if (!report && query.data && !query.isFetching && !query.isError)
      setReport(query.data)
  }, [report, query.data, query.isFetching, query.isError])
  if (editing)
    return (
      <FinanceFormBody>
        <Text className="text-xl font-bold">Report dates</Text>
        <Text className="text-sm text-muted-foreground">
          UTC dates on or after bookkeeping began. Applying dates starts a new
          snapshot.
        </Text>
        <ClassicOrdersFilterRow
          active={preset?.key ?? "custom"}
          labels={Object.fromEntries(
            presets.map((entry) => [entry.key, entry.label]),
          )}
          onChange={(key) => {
            const next = presets.find((entry) => entry.key === key)
            if (!next) return
            setPickedPreset(key)
            setFrom(next.from)
            setThrough(next.through)
            setError(undefined)
          }}
          values={presets.map((entry) => entry.key)}
        />
        <View className="flex-row items-center gap-2 px-0.5">
          <Icon name="Calendar" className="size-[16px] text-muted-foreground" />
          <Text className="min-w-0 flex-1 text-sm font-bold">
            {preset ? financeReportRangeLabel(preset) : "Custom dates"}
            {preset?.clamped ? (
              <Text className="text-sm font-normal text-muted-foreground">
                {" "}
                · from when your books start
              </Text>
            ) : null}
          </Text>
        </View>
        <FinanceBankDateField
          label="From"
          value={from}
          onChange={setFrom}
          minimum={new Date(book.startsAt).toISOString().slice(0, 10)}
          maximum={new Date().toISOString().slice(0, 10)}
        />
        <FinanceBankDateField
          label="Through"
          value={through}
          onChange={setThrough}
          minimum={new Date(book.startsAt).toISOString().slice(0, 10)}
          maximum={new Date().toISOString().slice(0, 10)}
        />
        {error ? <StatusBanner message={error} tone="destructive" /> : null}
        <ActionButton
          onPress={() => {
            try {
              onWindow({
                ...prepareFinanceStatementRange(from, through, book.startsAt),
                revision: window.revision + 1,
              })
            } catch (failure) {
              setError(
                failure instanceof Error
                  ? failure.message
                  : "Check report dates.",
              )
            }
          }}
        >
          Apply dates
        </ActionButton>
        <ActionButton variant="outline" onPress={() => setEditing(false)}>
          Back to reports
        </ActionButton>
      </FinanceFormBody>
    )
  return (
    <ScrollView
      className="flex-1"
      contentContainerStyle={{
        paddingHorizontal: 22,
        paddingBottom: 48,
        gap: 16,
      }}
    >
      <Text className="text-sm text-muted-foreground">
        {financeDisplayDate(window.from)} – {financeDisplayDate(window.through)}{" "}
        · UTC
      </Text>
      {report ? (
        <FinanceSummary
          label="Net, recorded entries"
          amount={formatFinanceMoney(
            report.profitAndLoss.netProfitMinor,
            report.currencyCode,
          )}
          sub="Recorded entries only"
          pill={{ label: "Partial records", tone: "draft" }}
          stats={[
            {
              label: "Revenue",
              value: formatFinanceMoney(
                report.profitAndLoss.revenueMinor,
                report.currencyCode,
              ),
            },
            {
              label: "Expenses",
              value: formatFinanceMoney(
                report.profitAndLoss.expensesMinor,
                report.currencyCode,
              ),
            },
            {
              label: "Closing cash",
              value: formatFinanceMoney(
                report.cashFlow.closingMinor,
                report.currencyCode,
              ),
            },
          ]}
        />
      ) : !query.isError ? (
        <Skeleton className="h-44 rounded-none" />
      ) : null}
      <View className="flex-row flex-wrap gap-3">
        <View className="min-w-[140px] flex-1">
          <ActionButton
            icon="Calendar"
            variant="outline"
            onPress={() => setEditing(true)}
          >
            Change dates
          </ActionButton>
        </View>
        <View className="min-w-[140px] flex-1">
          <ActionButton
            icon="RefreshCw"
            variant="outline"
            disabled={query.isFetching}
            onPress={() =>
              onWindow({ ...window, revision: window.revision + 1 })
            }
          >
            Refresh report
          </ActionButton>
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: showCoverage }}
        className="min-h-12 flex-row items-center justify-between gap-3"
        onPress={() => setShowCoverage(!showCoverage)}
      >
        <Text className="min-w-0 flex-1 text-sm font-semibold text-primary">
          What’s missing from this report
        </Text>
        <Icon
          name={showCoverage ? "ChevronUp" : "ChevronDown"}
          className="size-[16px] text-primary"
        />
      </Pressable>
      {showCoverage ? (
        <View className="gap-2 border-t border-border py-4">
          <Text className="text-sm [-rn-line-height:22] text-foreground">
            Order sales, stock costs and starting balances aren’t fully counted,
            so these totals aren’t your full profit or financial position. Money
            received from Orders is held as Order collections, not counted as
            sales.
          </Text>
          <Text className="text-sm [-rn-line-height:22] text-muted-foreground">
            Posted Finance entries only. Sales, Customer, stock and opening
            records may be incomplete. Refresh to include newer entries;
            changing dates starts a new snapshot.
          </Text>
          {report ? (
            <Text className="text-sm [-rn-line-height:22] text-muted-foreground">
              {report.currencyCode} · Snapshot {report.snapshotSequence}
              {"\n"}Coverage:{" "}
              {report.coverage.replaceAll("_", " ").toLowerCase()}
              {"\n"}Missing coverage:{" "}
              {report.coverageGaps.map(financeCoverageGapLabel).join(", ")}
            </Text>
          ) : null}
        </View>
      ) : null}
      {!report && query.isError ? (
        <StatusBanner
          title="Reports unavailable"
          message={query.error.message}
          tone="destructive"
          actionLabel="Try again"
          onActionPress={() => void query.refetch()}
        />
      ) : null}
      {report ? (
        <ReportContents report={report} />
      ) : query.isError ? (
        <Text>Reports could not be loaded.</Text>
      ) : (
        <DetailSkeleton label="Loading report snapshot" rows={4} />
      )}
    </ScrollView>
  )
}
type ReportTab = "profit" | "cash" | "balance" | "trial"
const REPORT_TABS: ReportTab[] = ["profit", "cash", "balance", "trial"]
const REPORT_TAB_LABELS: Record<ReportTab, string> = {
  profit: "Profit and loss",
  cash: "Cash flow",
  balance: "Balance sheet",
  trial: "Trial balance",
}
function BalancedPill({ balanced }: { balanced: boolean }) {
  return balanced ? (
    <StatusPill icon="Check" label="Balanced" tone="ok" />
  ) : (
    <StatusPill icon="AlertCircle" label="Doesn't balance" tone="danger" />
  )
}
function ReportContents({ report }: { report: FinanceReport }) {
  const router = useRouter()
  const [tab, setTab] = useState<ReportTab>("profit")
  const currency = report.currencyCode
  const amount = (label: string, value: string, total = false) => (
    <ReportAmount
      key={label}
      label={label}
      amount={value}
      currency={currency}
      total={total}
    />
  )
  const account = (
    id: string,
    label: string,
    value: string,
    cumulative = false,
  ) => (
    <ReportAmount
      key={id}
      label={label}
      amount={value}
      currency={currency}
      onPress={() =>
        router.push({
          pathname: "/finance-report-account/[accountId]",
          params: {
            accountId: id,
            from: (cumulative
              ? report.bookkeepingStartsAt
              : report.from
            ).toISOString(),
            through: report.through.toISOString(),
            snapshot: report.snapshotSequence,
          },
        } as Href)
      }
    />
  )
  const p = report.profitAndLoss
  const orders = report.orderCollections
  const c = report.cashFlow
  const b = report.balanceSheet
  const t = report.trialBalance
  return (
    <View className="gap-3">
      <ClassicOrdersFilterRow
        active={tab}
        labels={REPORT_TAB_LABELS}
        onChange={setTab}
        values={REPORT_TABS}
      />
      {tab === "profit" ? (
        <>
          <ReportLead
            amount={p.netProfitMinor}
            currency={currency}
            label="Net profit / loss"
          />
          <ReportRows>
            {amount("Revenue", p.revenueMinor)}
            {amount("Cost of sales", p.costOfSalesMinor)}
            {amount("Gross profit", p.grossProfitMinor, true)}
            {amount("Other expenses", p.expensesMinor)}
            {amount("Net profit / loss", p.netProfitMinor, true)}
          </ReportRows>
          {p.accounts.length ? <ReportCaption>Accounts</ReportCaption> : null}
          <ReportRows>
            {p.accounts.map((a) =>
              account(
                a.accountId,
                `${a.code} · ${a.name}`,
                a.periodBalanceMinor,
              ),
            )}
          </ReportRows>
          {orders && orders.receivedMinor !== "0" ? (
            <ReportRows>
              {account(
                orders.accountId,
                "Order money not counted as sales",
                orders.receivedMinor,
              )}
            </ReportRows>
          ) : null}
          <ReportNote>
            Recorded entries only. Order sales and stock costs may not be fully
            counted.
          </ReportNote>
        </>
      ) : null}
      {tab === "cash" ? (
        <>
          {!c.reconciled ? (
            <StatusBanner
              message="Cash flow does not reconcile. Review the difference."
              tone="destructive"
            />
          ) : null}
          {!c.classificationComplete ? (
            <StatusBanner
              message="Some cash entries need classification before relying on category totals."
              tone="warning"
            />
          ) : null}
          <ReportLead
            amount={c.closingMinor}
            currency={currency}
            label="Closing cash and bank"
          />
          <ReportRows>
            {amount("Opening cash and bank", c.openingMinor)}
            {amount("Operating movement", c.operatingMinor)}
            {amount("Owner financing", c.financingMinor)}
            {amount("Transfers and clearing", c.transfersAndClearingMinor)}
            {amount("Opening imports", c.openingAdjustmentsMinor)}
            {amount("Unclassified movement", c.unclassifiedMinor)}
            {amount("Net change", c.netChangeMinor, true)}
            {amount("Closing cash and bank", c.closingMinor, true)}
            {amount("Reconciliation difference", c.differenceMinor)}
          </ReportRows>
          {c.groups.length ? <ReportCaption>By source</ReportCaption> : null}
          <ReportRows>
            {c.groups.map((g) =>
              amount(
                `${cashSourceLabel(g.sourceKind)} · ${CASH_CATEGORY_LABELS[g.category] ?? "Unclassified"}`,
                g.netMinor,
              ),
            )}
          </ReportRows>
          <ReportNote>
            Cash and bank only. Clearing excluded, internal transfers cancel,
            and owner-paid bills don't move business cash.
          </ReportNote>
        </>
      ) : null}
      {tab === "balance" ? (
        <>
          {!b.balanced ? (
            <StatusBanner
              message="Balance sheet does not balance. Review the journal difference."
              tone="destructive"
            />
          ) : null}
          <ReportLead
            amount={b.assetsMinor}
            badge={<BalancedPill balanced={b.balanced} />}
            currency={currency}
            label="Assets"
          />
          {[
            { title: "Assets", values: b.assets, total: b.assetsMinor },
            {
              title: "Liabilities",
              values: b.liabilities,
              total: b.liabilitiesMinor,
            },
            {
              title: "Posted equity",
              values: b.equity,
              total: b.postedEquityMinor,
            },
          ].map((g) => (
            <View key={g.title} className="gap-2">
              <ReportCaption>{g.title}</ReportCaption>
              <ReportRows>
                {g.values.map((a) =>
                  account(
                    a.accountId,
                    `${a.code} · ${a.name}`,
                    a.closingBalanceMinor,
                    true,
                  ),
                )}
                {amount(`Total ${g.title.toLowerCase()}`, g.total, true)}
              </ReportRows>
            </View>
          ))}
          <ReportRows>
            {amount("Unclosed earnings", b.unclosedEarningsMinor)}
            {amount("Total equity", b.totalEquityMinor, true)}
            {amount(
              "Liabilities and equity",
              b.liabilitiesAndEquityMinor,
              true,
            )}
            {amount("Equation difference", b.differenceMinor)}
          </ReportRows>
          <ReportNote>
            Balances through the end date, from when your books start. Unclosed
            earnings don't depend on the profit and loss start date.
          </ReportNote>
        </>
      ) : null}
      {tab === "trial" ? (
        <>
          {!t.balanced ? (
            <StatusBanner
              message="Trial balance does not balance. Resolve the journal difference."
              tone="destructive"
            />
          ) : null}
          <ReportLead
            amount={t.debitMinor}
            badge={<BalancedPill balanced={t.balanced} />}
            currency={currency}
            label="Total debits"
          />
          <ReportRows>
            {amount("Total debits", t.debitMinor, true)}
            {amount("Total credits", t.creditMinor, true)}
            {amount("Journal difference", t.differenceMinor)}
          </ReportRows>
          {t.accounts.map((a) => (
            <View key={a.accountId} className="gap-2">
              <ReportRows>
                {account(
                  a.accountId,
                  `${a.code} · ${a.name}`,
                  a.closingBalanceMinor,
                  true,
                )}
                {amount("Debit", a.closingDebitMinor)}
                {amount("Credit", a.closingCreditMinor)}
              </ReportRows>
            </View>
          ))}
          <ReportNote>
            Equal debits and credits confirm the journal balances; they don't
            prove records are complete.
          </ReportNote>
        </>
      ) : null}
      <ReportExportActions
        filename={`finance-report-${report.through.toISOString().slice(0, 10)}-snapshot-${report.snapshotSequence}.csv`}
        build={async () => buildFinanceReportCsv(report)}
      />
    </View>
  )
}
