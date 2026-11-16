"use client"
import { Button, Skeleton } from "@ewatrade/ui"
import {
  ArrowRight01Icon,
  InformationCircleIcon,
  Link01Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  type BankConnection,
  PROVIDERS,
  connectionStatus,
  maskedNumber,
} from "./connected-banking-model"
import {
  BalanceBlock,
  KindBadge,
  PreviewBadge,
  ProviderTile,
  StatusBadge,
} from "./connected-banking-parts"
import {
  useBankConnections,
  useConnectBankNavigation,
  useConnectedBankingAvailability,
} from "./use-connected-banking"

/** "Connect business account · Preview" — rendered only when the gate is open. */
export function ConnectBankButton({
  size = "default",
  variant = "outline",
  className,
}: {
  size?: "default" | "sm"
  variant?: "outline" | "default"
  className?: string
}) {
  const navigate = useConnectBankNavigation()
  return (
    <Button
      type="button"
      size={size}
      variant={variant}
      className={className}
      onClick={() => navigate("choose")}
    >
      <HugeiconsIcon
        icon={Link01Icon}
        data-icon="inline-start"
        aria-hidden="true"
      />
      Connect business account
      <PreviewBadge className="ml-0.5" />
    </Button>
  )
}

/** Money accounts header entry; hidden entirely while the feature is off. */
export function ConnectBankHeaderButton() {
  const { enabled } = useConnectedBankingAvailability()
  if (!enabled) return null
  return <ConnectBankButton className="max-md:hidden" />
}

/**
 * Connected Kuda Business / Monnify accounts on Money accounts, kept apart
 * from recorded balances and manual bank details. Off (and silent) unless
 * connected banking is available for this business.
 */
export function ConnectedAccountsSection({
  showRecordedBalances = true,
}: { showRecordedBalances?: boolean }) {
  const { enabled } = useConnectedBankingAvailability()
  const connections = useBankConnections(enabled)
  const navigate = useConnectBankNavigation()
  if (!enabled) return null
  if (connections.isPending)
    return (
      <output aria-label="Loading connected accounts">
        <Skeleton className="h-20 rounded-xl" />
      </output>
    )
  // A failed read stays quiet here: the rest of Money accounts still works.
  if (connections.isError) return null
  const rows = connections.data
  if (!rows.length)
    return (
      <section className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-muted/40 p-4">
        <span className="flex -space-x-1.5" aria-hidden="true">
          <ProviderTile provider="KUDA" />
          <ProviderTile provider="MONNIFY" />
        </span>
        <span className="grid min-w-0 flex-1 basis-60 gap-0.5">
          <b className="flex flex-wrap items-center gap-1.5 font-semibold">
            Connect a business account <PreviewBadge />
          </b>
          <small className="text-sm text-muted-foreground">
            {showRecordedBalances
              ? "See the real balance and activity from Kuda Business or Monnify next to what you record."
              : "See your balance and transactions from Kuda Business or Monnify."}
          </small>
        </span>
        <ConnectBankButton variant="default" className="max-sm:w-full" />
      </section>
    )
  return (
    <section
      className="grid gap-3"
      aria-labelledby="connected-accounts-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="connected-accounts-heading"
          className="flex items-center gap-1.5 text-base font-medium"
        >
          <HugeiconsIcon
            icon={Link01Icon}
            className="size-4"
            aria-hidden="true"
          />
          Connected accounts <PreviewBadge />
        </h2>
        <ConnectBankButton size="sm" />
      </div>
      <ul className="grid divide-y divide-border rounded-xl border border-border">
        {rows.map((connection) => (
          <li key={connection.id}>
            <ConnectionRow
              connection={connection}
              onOpen={() => navigate("detail", { connectionId: connection.id })}
            />
          </li>
        ))}
      </ul>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <HugeiconsIcon
          icon={InformationCircleIcon}
          className="size-3.5 shrink-0"
          aria-hidden="true"
        />
        Connected balances come from Kuda and Monnify.
        {showRecordedBalances
          ? " Recorded balances below are what EwaTrade counted."
          : null}
      </p>
    </section>
  )
}

function ConnectionRow({
  connection,
  onOpen,
}: {
  connection: BankConnection
  onOpen: () => void
}) {
  const p = PROVIDERS[connection.provider]
  const status = connectionStatus(connection)
  return (
    <button
      type="button"
      onClick={onOpen}
      className="grid w-full grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-3 text-left first:rounded-t-xl last:rounded-b-xl hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:grid-cols-[auto_1fr_minmax(10rem,auto)_auto_auto]"
    >
      <ProviderTile provider={connection.provider} />
      <span className="grid min-w-0 gap-0.5">
        <b className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
          {p.name} · {p.rowLabel}
          <KindBadge provider={connection.provider} />
          {connection.environment === "TEST" ? (
            <span className="text-xs font-normal text-muted-foreground">
              Test
            </span>
          ) : null}
        </b>
        <small className="truncate text-xs text-muted-foreground">
          {connection.accountName ?? p.name} ·{" "}
          {maskedNumber(connection.accountNumberSuffix)}
        </small>
      </span>
      <span className="col-span-3 col-start-2 row-start-2 sm:col-span-1 sm:col-start-auto sm:row-start-auto">
        <BalanceBlock connection={connection} />
      </span>
      <span className="col-start-3 row-start-1 sm:col-start-auto">
        <StatusBadge {...status} />
      </span>
      <HugeiconsIcon
        icon={ArrowRight01Icon}
        className="size-4 text-muted-foreground max-sm:hidden"
        aria-hidden="true"
      />
    </button>
  )
}
