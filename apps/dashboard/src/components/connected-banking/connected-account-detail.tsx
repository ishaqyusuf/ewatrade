"use client"
import { FormFeedback } from "@/components/forms/form-feedback"
import { SheetFrame } from "@/components/sheets/sheet-frame"
import { useTRPC } from "@/trpc/client"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  Button,
  cn,
  toast,
} from "@ewatrade/ui"
import {
  Clock01Icon,
  File01Icon,
  Key01Icon,
  Link01Icon,
  LockIcon,
  RefreshIcon,
  SentIcon,
  Tick02Icon,
  Unlink01Icon,
  Wallet01Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useMutation } from "@tanstack/react-query"
import Link from "next/link"
import { useState } from "react"
import {
  ConnectedAccountActivity,
  useConnectedBankingActivity,
} from "./connected-account-activity"
import { ConnectedFinanceAccountLink } from "./connected-finance-account-link"
import { ConnectedPayouts } from "./connected-payouts"
import { ConnectedStatementEntries } from "./connected-statement-entries"
import {
  type BankConnection,
  PROVIDERS,
  balanceView,
  connectionStatus,
  formatDay,
  formatReadTime,
  maskedNumber,
} from "./connected-banking-model"
import {
  BalanceBlock,
  DetailRows,
  KindBadge,
  Notice,
  PreviewBadge,
  ProviderTile,
  StatusBadge,
} from "./connected-banking-parts"
import { useInvalidateConnectedBanking } from "./use-connected-banking"

const statusNote = (connection: BankConnection) => {
  const p = PROVIDERS[connection.provider]
  switch (connection.status) {
    case "PENDING_VERIFICATION":
      return {
        tone: "info" as const,
        icon: Clock01Icon,
        text: (
          <>
            <b className="font-medium">Checking your account with {p.short}.</b>{" "}
            Balance appears once it's confirmed.
          </>
        ),
      }
    case "FAILED":
      return {
        tone: "bad" as const,
        text: (
          <>
            <b className="font-medium">
              {p.short} didn't confirm this account.
            </b>{" "}
            Connect it again with the right keys.
          </>
        ),
      }
    case "PAUSED":
      return {
        tone: "info" as const,
        text: (
          <>
            <b className="font-medium">Paused.</b> EwaTrade isn't reading
            balance or activity.
          </>
        ),
      }
    default:
      if (connection.balance.state === "UNAVAILABLE")
        return {
          tone: "bad" as const,
          text: (
            <>
              <b className="font-medium">
                {p.short} hasn't returned a balance.
              </b>{" "}
              EwaTrade won't show a recorded total in its place. Try refreshing.
            </>
          ),
        }
      if (connection.balance.state === "STALE")
        return {
          tone: "warn" as const,
          text: (
            <>
              <b className="font-medium">
                {p.short} hasn't answered
                {connection.lastErrorAt
                  ? ` since ${formatReadTime(connection.lastErrorAt)}`
                  : " recently"}
                .
              </b>{" "}
              The balance shown is the last verified value.
            </>
          ),
        }
      return null
  }
}

/** A connected account: provider balance, what works now, details, owner controls. */
export function ConnectedAccountDetail(props: ConnectedAccountDetailProps) {
  const { connection, canRefresh } = props
  return (
    <AccountDetail
      key={`${connection.id}:${connection.connectionVersion}:${connection.status}:${canRefresh}`}
      {...props}
    />
  )
}

type ConnectedAccountDetailProps = {
  canUseFinance: boolean
  connection: BankConnection
  isOwner: boolean
  canRefresh: boolean
  onReplace: () => void
  onReconnect: () => void
  onClose: () => void
}

function AccountDetail({
  canUseFinance,
  connection,
  isOwner,
  canRefresh,
  onReplace,
  onReconnect,
  onClose,
}: ConnectedAccountDetailProps) {
  const trpc = useTRPC()
  const invalidate = useInvalidateConnectedBanking()
  const p = PROVIDERS[connection.provider]
  const status = connectionStatus(connection)
  const note = statusNote(connection)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [payoutsOpen, setPayoutsOpen] = useState(false)
  const [statementOpen, setStatementOpen] = useState(false)
  const [financeLinkOpen, setFinanceLinkOpen] = useState(false)
  const {
    activity,
    close: closeActivity,
    load: loadActivity,
  } = useConnectedBankingActivity(connection)

  const refresh = useMutation(
    trpc.connectedBanking.refreshBalance.mutationOptions({
      onSuccess: ({ connection: next, refreshed }) => {
        if (refreshed) toast.success(`Balance updated from ${p.short}.`)
        else if (next.balance.state === "FRESH")
          toast.success("The balance is already up to date.")
        else
          toast.warning(
            `${p.short} isn't responding. Showing the last verified balance.`,
          )
      },
      onError: (error) => toast.error(error.message),
      onSettled: () => void invalidate(),
    }),
  )
  const disconnect = useMutation(
    trpc.connectedBanking.disconnect.mutationOptions({
      onSuccess: async () => {
        setConfirmOpen(false)
        toast.success("Disconnected. Old receipts and recorded payments stay.")
        await invalidate()
        onClose()
      },
    }),
  )
  const pause = useMutation(
    trpc.connectedBanking.pause.mutationOptions({
      onSuccess: async () => {
        toast.success("Bank connection paused.")
        await invalidate()
      },
      onError: (error) => toast.error(error.message),
    }),
  )
  const sync = useMutation(
    trpc.connectedBanking.syncStatementPage.mutationOptions(),
  )
  const scope = {
    connectionId: connection.id,
    connectionVersion: connection.connectionVersion,
  }

  const connected = connection.status === "CONNECTED"
  if (connected && canRefresh && canUseFinance && financeLinkOpen)
    return (
      <ConnectedFinanceAccountLink
        {...scope}
        isOwner={isOwner}
        onBack={() => setFinanceLinkOpen(false)}
      />
    )

  if (canRefresh && payoutsOpen)
    return (
      <ConnectedPayouts
        canUseFinance={canUseFinance}
        connection={connection}
        isOwner={isOwner}
        onBack={() => setPayoutsOpen(false)}
      />
    )
  if (connected && canRefresh && statementOpen)
    return (
      <ConnectedStatementEntries
        connection={connection}
        onBack={() => setStatementOpen(false)}
      />
    )

  if (connected && canRefresh && activity)
    return (
      <SheetFrame
        title="Transactions"
        description={`${p.name} · ${p.rowLabel} ${maskedNumber(connection.accountNumberSuffix)}`}
        back={{ label: "Account details", onClick: closeActivity }}
        popupClassName="sm:w-[min(640px,100vw)] sm:max-w-[640px]"
      >
        <ConnectedAccountActivity activity={activity} onLoad={loadActivity} />
        <div className="mt-4 grid gap-2 border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            disabled={sync.isPending}
            onClick={() => sync.mutate(scope)}
          >
            {sync.isPending
              ? "Saving activity…"
              : sync.data?.status === "IMPORTED" && sync.data.hasMore
                ? "Save next statement page"
                : "Save statement activity"}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setStatementOpen(true)}
          >
            View saved activity
          </Button>
          {sync.data?.status === "IMPORTED" ? (
            <p role="status" className="text-sm text-muted-foreground">
              {sync.data.imported} entries saved.
              {sync.data.conflicts
                ? ` ${sync.data.conflicts} entries need review.`
                : ""}
              {sync.data.completedThrough
                ? ` Synced through ${formatReadTime(sync.data.completedThrough)}.`
                : ""}
            </p>
          ) : sync.data?.status === "BUSY" ||
            sync.data?.status === "UNAVAILABLE" ? (
            <p role="status" className="text-sm text-muted-foreground">
              Statement sync is unavailable. Try again shortly.
            </p>
          ) : null}
          {sync.error ? (
            <FormFeedback appearance="dashboard">
              {sync.error.message}
            </FormFeedback>
          ) : null}
        </div>
      </SheetFrame>
    )

  return (
    <SheetFrame
      title={`${p.name} · ${p.rowLabel}`}
      description={`${connection.accountName ?? p.name} · ${maskedNumber(connection.accountNumberSuffix)}`}
      header={
        <span className="flex flex-wrap items-center gap-1.5">
          <StatusBadge {...status} />
          <PreviewBadge />
        </span>
      }
      popupClassName="sm:w-[min(640px,100vw)] sm:max-w-[640px]"
    >
      <div className="grid gap-5">
        {note ? (
          <Notice tone={note.tone} icon={note.icon}>
            {note.text}
          </Notice>
        ) : null}
        <section
          aria-label="Balance"
          className={cn(
            "flex items-center gap-4 rounded-xl border border-border p-4",
            connected &&
              connection.balance.state === "FRESH" &&
              "bg-emerald-500/[0.04]",
            connection.balance.state === "STALE" && "bg-amber-500/[0.04]",
          )}
        >
          <ProviderTile provider={connection.provider} size="lg" />
          <BalanceBlock
            connection={connection}
            size="lg"
            refreshing={refresh.isPending}
          />
        </section>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!connected || !canRefresh || refresh.isPending}
            onClick={() => refresh.mutate({ connectionId: connection.id })}
          >
            <HugeiconsIcon
              icon={RefreshIcon}
              data-icon="inline-start"
              aria-hidden="true"
              className={cn(refresh.isPending && "motion-safe:animate-spin")}
            />
            {refresh.isPending ? "Refreshing…" : "Refresh balance"}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!connected || !canRefresh}
            onClick={() => void loadActivity()}
          >
            <HugeiconsIcon
              icon={File01Icon}
              data-icon="inline-start"
              aria-hidden="true"
            />
            View transactions
          </Button>
          {canRefresh ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => setPayoutsOpen(true)}
            >
              <HugeiconsIcon
                icon={SentIcon}
                data-icon="inline-start"
                aria-hidden="true"
              />
              {connection.readiness.payouts ? "Send payout" : "Payout history"}
            </Button>
          ) : null}
          {canRefresh && connection.readiness.paymentConfirmation ? (
            <Button variant="outline" render={<Link href="/orders" />}>
              <HugeiconsIcon
                icon={Tick02Icon}
                data-icon="inline-start"
                aria-hidden="true"
              />
              Find order to verify
            </Button>
          ) : null}
        </div>
        {connection.provider === "MONNIFY" ? (
          <Notice icon={Wallet01Icon}>
            This is your Monnify wallet. Customer payments can settle to another
            bank, so they may not raise this balance.
          </Notice>
        ) : null}
        <section className="grid gap-2">
          <h3 className="text-sm font-medium">Details</h3>
          <DetailRows
            rows={[
              [
                "Provider",
                <span
                  key="provider"
                  className="inline-flex items-center gap-1.5"
                >
                  {p.name} <KindBadge provider={connection.provider} />
                </span>,
              ],
              [
                connection.provider === "KUDA" ? "Account name" : "Wallet",
                connection.accountName ?? "—",
              ],
              [
                p.accountLabel,
                <span key="number" className="font-mono tabular-nums">
                  {maskedNumber(connection.accountNumberSuffix)}
                </span>,
              ],
              ...(connection.bankName
                ? [["Bank", connection.bankName] as [string, string]]
                : []),
              [
                "Environment",
                connection.environment === "LIVE" ? "Live" : "Test",
              ],
              [
                "Connected",
                connection.lastVerifiedAt
                  ? formatDay(connection.lastVerifiedAt)
                  : formatDay(connection.createdAt),
              ],
            ]}
          />
        </section>
        {connected && canRefresh && canUseFinance ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border p-3">
            <h3 className="text-sm font-medium">Finance account</h3>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setFinanceLinkOpen(true)}
            >
              {isOwner ? "Manage link" : "View link"}
            </Button>
          </div>
        ) : null}
        <section className="grid gap-2 rounded-xl border border-border p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-medium">
              <HugeiconsIcon
                icon={LockIcon}
                className="size-3.5"
                aria-hidden="true"
              />
              Connection
            </h3>
            <small className="text-xs text-muted-foreground">Owner only</small>
          </div>
          {isOwner ? (
            <div className="flex flex-wrap gap-2">
              {connection.status === "FAILED" ? (
                <Button type="button" size="sm" onClick={onReconnect}>
                  <HugeiconsIcon
                    icon={Link01Icon}
                    data-icon="inline-start"
                    aria-hidden="true"
                  />
                  Connect again
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onReplace}
                >
                  <HugeiconsIcon
                    icon={Key01Icon}
                    data-icon="inline-start"
                    aria-hidden="true"
                  />
                  {connection.status === "PAUSED"
                    ? "Resume with keys"
                    : "Replace keys"}
                </Button>
              )}
              {connected ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pause.isPending}
                  onClick={() => pause.mutate(scope)}
                >
                  {pause.isPending ? "Pausing…" : "Pause connection"}
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={() => setConfirmOpen(true)}
              >
                <HugeiconsIcon
                  icon={Unlink01Icon}
                  data-icon="inline-start"
                  aria-hidden="true"
                />
                Disconnect
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Only the business owner can replace keys or disconnect.
            </p>
          )}
        </section>
      </div>
      <AlertDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!disconnect.isPending) setConfirmOpen(open)
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle className="text-lg font-medium">
            Disconnect {p.name}?
          </AlertDialogTitle>
          <AlertDialogDescription className="text-sm text-muted-foreground">
            EwaTrade stops reading the balance and activity and deletes the
            saved keys. Your{" "}
            {connection.provider === "KUDA"
              ? "Kuda account and money stay with Kuda"
              : "Monnify wallet and money stay with Monnify"}
            .
          </AlertDialogDescription>
          <Notice>
            Recorded payments, receipts and Finance entries stay in EwaTrade.
            Nothing is reversed.
          </Notice>
          {disconnect.error ? (
            <FormFeedback appearance="dashboard">
              {disconnect.error.message}
            </FormFeedback>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={disconnect.isPending}>
              Keep connected
            </AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={disconnect.isPending}
              onClick={() => disconnect.mutate({ connectionId: connection.id })}
            >
              {disconnect.isPending ? "Disconnecting…" : "Disconnect"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SheetFrame>
  )
}
