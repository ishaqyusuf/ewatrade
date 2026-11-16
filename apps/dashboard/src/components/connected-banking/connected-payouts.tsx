"use client"

import { FormFeedback } from "@/components/forms/form-feedback"
import { amountInput } from "@/components/finance/review-changes"
import { SheetFrame } from "@/components/sheets/sheet-frame"
import type { AssistantPayoutDraft } from "@/hooks/use-assistant-payout-draft"
import { useFinanceParams } from "@/hooks/use-finance-params"
import { useTRPC, useTRPCClient } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { Button, ControlField, Input, MoneyInput } from "@ewatrade/ui"
import {
  formatFinanceMoney,
  parseFinanceMoney,
} from "@ewatrade/utils/finance-money"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useRef, useState } from "react"
import {
  type BankConnection,
  PROVIDERS,
  maskedNumber,
} from "./connected-banking-model"
import { DetailRows } from "./connected-banking-parts"
import { connectedPayoutAccountingStatus } from "./connected-payout-accounting-status"
import { ConnectedPayoutRecipientFields } from "./connected-payout-recipient-fields"

type Payout = RouterOutputs["connectedBanking"]["payout"]["get"]

const statusLabels: Record<Payout["status"], string> = {
  REVIEWED: "Ready for review",
  APPROVED: "Approved, waiting for submission",
  SUBMITTING: "Submitting",
  PENDING: "Pending at provider",
  AWAITING_PROVIDER_AUTHORIZATION: "Provider approval required",
  UNKNOWN: "Waiting for provider confirmation",
  SUCCEEDED_UNPOSTED: "Sent",
  FAILED: "Failed",
  REVERSED_UNPOSTED: "Reversed",
  BLOCKED: "Stopped before submission",
}

const canReconcile = (status: Payout["status"]) =>
  status === "SUBMITTING" ||
  status === "PENDING" ||
  status === "AWAITING_PROVIDER_AUTHORIZATION" ||
  status === "UNKNOWN" ||
  status === "SUCCEEDED_UNPOSTED"

export function ConnectedPayouts({
  canUseFinance,
  connection,
  isOwner,
  initialPayoutId = null,
  assistantDraft,
  onBack,
}: {
  canUseFinance: boolean
  connection: BankConnection
  isOwner: boolean
  initialPayoutId?: string | null
  assistantDraft?: AssistantPayoutDraft
  onBack: () => void
}) {
  const trpc = useTRPC()
  const client = useTRPCClient()
  const queryClient = useQueryClient()
  const { close, setParams } = useFinanceParams()
  const [payoutId, setPayoutId] = useState(initialPayoutId)
  const [recipient, setRecipient] = useState({
    bankCode: "",
    accountNumber: "",
  })
  const { bankCode, accountNumber } = recipient
  const [amount, setAmount] = useState(() =>
    assistantDraft ? amountInput(assistantDraft.amountMinor) : "",
  )
  const [narration, setNarration] = useState(
    assistantDraft?.purpose?.slice(0, 96) ?? "",
  )
  const [preparing, setPreparing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [providerCode, setProviderCode] = useState("")
  const [authorizingProvider, setAuthorizingProvider] = useState(false)
  const pendingReview = useRef(false)
  const providerAuthorization = useRef(false)
  const request = useRef<{ binding: string; operationId: string } | null>(null)
  const scope = {
    connectionId: connection.id,
    connectionVersion: connection.connectionVersion,
  }
  const providerCanSend =
    connection.status === "CONNECTED" && connection.readiness.payouts
  const history = useQuery(
    trpc.connectedBanking.payout.list.queryOptions({
      connectionId: connection.id,
    }),
  )
  const hasLink = useQuery(
    trpc.connectedBanking.payout.hasFinanceLink.queryOptions(scope, {
      enabled: providerCanSend,
      retry: false,
    }),
  )
  const canReadFinanceSource =
    canUseFinance &&
    !assistantDraft &&
    providerCanSend &&
    hasLink.data?.linked === true
  const source = useQuery(
    trpc.connectedBanking.finance.accounts.queryOptions(scope, {
      enabled: canReadFinanceSource,
      retry: false,
    }),
  )
  const financeLink = canReadFinanceSource ? source.data?.link : undefined
  const control = useQuery(trpc.connectedBanking.payout.control.queryOptions())
  const stop = useMutation(
    trpc.connectedBanking.payout.setStopped.mutationOptions({
      onSettled: () => control.refetch(),
    }),
  )
  const detail = useQuery(
    trpc.connectedBanking.payout.get.queryOptions(
      { payoutId: payoutId ?? "", connectionId: connection.id },
      { enabled: Boolean(payoutId) },
    ),
  )
  const refresh = async () => {
    await history.refetch()
    if (payoutId) await detail.refetch()
  }
  const refreshFinance = () =>
    queryClient.invalidateQueries({ queryKey: trpc.finance.pathKey() })
  const approve = useMutation(
    trpc.connectedBanking.payout.approve.mutationOptions({
      networkMode: "always",
      retry: false,
      onSettled: refresh,
    }),
  )
  const reconcile = useMutation(
    trpc.connectedBanking.payout.reconcile.mutationOptions({
      onSuccess: async ({ reconciliation }) => {
        setNotice(
          reconciliation === "SOURCE_UNAVAILABLE"
            ? "Reconnect the same funding account to check this payout."
            : reconciliation === "NOT_DUE"
              ? "No new status yet. Try again shortly."
              : null,
        )
        if (reconciliation === "OBSERVED") await refreshFinance()
      },
      onSettled: refresh,
    }),
  )
  const sync = useMutation(
    trpc.connectedBanking.syncStatementPage.mutationOptions({
      onSuccess: async (result) => {
        setNotice(
          result.status === "BUSY"
            ? "Another statement sync is running. Try again shortly."
            : result.status === "UNAVAILABLE"
              ? "The bank statement is temporarily unavailable."
              : result.hasMore
                ? "More statement pages are ready to sync."
                : null,
        )
        if (result.status === "IMPORTED") await refreshFinance()
      },
      onSettled: refresh,
    }),
  )
  const provider = PROVIDERS[connection.provider]
  const payout = detail.data
  const sameConnection =
    connection.status === "CONNECTED" &&
    payout?.connectionId === connection.id &&
    payout.connectionVersion === connection.connectionVersion
  const financeStatus = payout ? connectedPayoutAccountingStatus(payout) : null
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
  const canAuthorizeMonnify = Boolean(
    payout?.canAuthorizeProvider &&
      connection.readiness.payoutProviderAuthorization &&
      sameConnection,
  )
  const payoutStopped = control.data?.stopped
  const busy =
    preparing ||
    authorizingProvider ||
    approve.isPending ||
    reconcile.isPending ||
    sync.isPending ||
    stop.isPending
  const failure =
    error ??
    approve.error?.message ??
    reconcile.error?.message ??
    sync.error?.message ??
    stop.error?.message ??
    hasLink.error?.message ??
    (canReadFinanceSource ? source.error?.message : null) ??
    detail.error?.message
  const canPrepare =
    providerCanSend && hasLink.isSuccess && !hasLink.data.linked

  async function prepare() {
    if (pendingReview.current || !canPrepare || assistantDraft?.payout) return
    setError(null)
    if (!bankCode || !/^\d{10}$/.test(accountNumber)) {
      setError(
        "Choose a bank and enter the recipient's 10-digit account number.",
      )
      return
    }
    let amountMinor: string
    try {
      amountMinor = parseFinanceMoney(amount)
    } catch (error) {
      setError(error instanceof Error ? error.message : "Enter a valid amount.")
      return
    }
    const description = narration.trim() || undefined
    const binding = JSON.stringify([
      bankCode,
      accountNumber,
      amountMinor,
      description,
    ])
    if (request.current?.binding !== binding)
      request.current = { binding, operationId: crypto.randomUUID() }
    pendingReview.current = true
    setPreparing(true)
    try {
      const reviewed = await client.connectedBanking.payout.prepare.mutate({
        ...scope,
        clientIntentId: request.current.operationId,
        bankCode,
        accountNumber,
        amountMinor,
        narration: description,
        ...(assistantDraft ? { assistantDraftId: assistantDraft.draftId } : {}),
      })
      request.current = null
      setRecipient((current) => ({ ...current, accountNumber: "" }))
      setPayoutId(reviewed.id)
      void history.refetch()
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not prepare this payout.",
      )
    } finally {
      pendingReview.current = false
      setPreparing(false)
    }
  }

  async function authorizeProvider() {
    if (
      !payout ||
      !canAuthorizeMonnify ||
      !/^\d{6}$/.test(providerCode) ||
      providerAuthorization.current
    )
      return
    providerAuthorization.current = true
    setAuthorizingProvider(true)
    setError(null)
    const authorizationCode = providerCode
    setProviderCode("")
    try {
      await client.connectedBanking.payout.authorizeProvider.mutate({
        payoutId: payout.id,
        reviewDigest: payout.reviewDigest,
        authorizationCode,
      })
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Provider authorization is unavailable.",
      )
    } finally {
      providerAuthorization.current = false
      setAuthorizingProvider(false)
      await refresh()
    }
  }

  return (
    <SheetFrame
      title={payoutId ? "Payout details" : "Bank payouts"}
      description={`${provider.name} · ${maskedNumber(connection.accountNumberSuffix)}`}
      closeDisabled={busy}
      back={{
        label: payoutId
          ? assistantDraft
            ? "Close"
            : "Payouts"
          : assistantDraft
            ? "Funding account"
            : "Account details",
        onClick: () => {
          if (busy) return
          if (payoutId && assistantDraft) {
            void close()
            return
          }
          if (payoutId) {
            setPayoutId(null)
            setNotice(null)
            setProviderCode("")
            approve.reset()
            reconcile.reset()
            return
          }
          onBack()
        },
      }}
    >
      <div className="grid gap-5">
        {payoutId ? (
          payout ? (
            <>
              <p className="text-sm font-medium">
                {payout.expired && payout.status === "REVIEWED"
                  ? "Review expired"
                  : statusLabels[payout.status]}
              </p>
              {financeStatus ? (
                <p className="text-sm text-muted-foreground">{financeStatus}</p>
              ) : null}
              <DetailRows
                rows={[
                  ["Recipient", payout.accountName],
                  [
                    "Bank account",
                    `${payout.bankName} ${maskedNumber(payout.accountSuffix)}`,
                  ],
                  ["Amount", formatFinanceMoney(payout.amountMinor, "NGN")],
                  [
                    "Maximum fee",
                    payout.feeLimitMinor === null
                      ? "Awaiting an approved fee"
                      : formatFinanceMoney(payout.feeLimitMinor, "NGN"),
                  ],
                  ...(payout.providerFeeMinor === null
                    ? []
                    : [
                        [
                          "Provider fee",
                          formatFinanceMoney(payout.providerFeeMinor, "NGN"),
                        ] as [string, string],
                      ]),
                  ["Reference", payout.providerReference],
                ]}
              />
              {payout.status === "AWAITING_PROVIDER_AUTHORIZATION" ? (
                canAuthorizeMonnify ? (
                  <form
                    className="grid gap-2"
                    onSubmit={(event) => {
                      event.preventDefault()
                      void authorizeProvider()
                    }}
                  >
                    <ControlField label="Monnify authorization code">
                      <Input
                        type="password"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={providerCode}
                        disabled={busy}
                        onChange={(event) =>
                          setProviderCode(event.target.value)
                        }
                      />
                    </ControlField>
                    <Button
                      type="submit"
                      disabled={busy || !/^\d{6}$/.test(providerCode)}
                    >
                      {authorizingProvider
                        ? "Authorizing…"
                        : "Authorize at Monnify"}
                    </Button>
                  </form>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {payout.providerAuthorizationClaimedAt
                      ? "Check Monnify for the authorization result."
                      : "Complete authorization with Monnify, then check the status here."}
                  </p>
                )
              ) : null}
              {payout.needsReview ? (
                <p className="text-sm text-muted-foreground">
                  This payout needs reconciliation review.
                </p>
              ) : null}
              {payoutStopped === false &&
              providerCanSend &&
              sameConnection &&
              ((payout.status === "REVIEWED" &&
                !payout.expired &&
                payout.feeLimitMinor !== null &&
                (canPrepare ||
                  (canUseFinance &&
                    providerCanSend &&
                    payout.hasFinanceIntent))) ||
                (payout.status === "APPROVED" &&
                  payout.dispatchDeadline &&
                  new Date(payout.dispatchDeadline).getTime() > Date.now())) ? (
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    approve.mutate({
                      payoutId: payout.id,
                      reviewDigest: payout.reviewDigest,
                    })
                  }
                >
                  {approve.isPending
                    ? "Saving approval…"
                    : payout.status === "APPROVED"
                      ? "Retry submission"
                      : "Approve and send"}
                </Button>
              ) : null}
              {canReconcile(payout.status) ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => reconcile.mutate({ payoutId: payout.id })}
                >
                  {reconcile.isPending ? "Checking…" : "Check provider status"}
                </Button>
              ) : null}
              {canSyncStatement ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => sync.mutate(scope)}
                >
                  {sync.isPending ? "Syncing…" : "Sync bank statement"}
                </Button>
              ) : null}
            </>
          ) : detail.isPending ? (
            <p className="text-sm">Loading payout…</p>
          ) : detail.isSuccess ? (
            <FormFeedback appearance="dashboard">
              This payout doesn't belong to the selected connection.
            </FormFeedback>
          ) : null
        ) : (
          <>
            {typeof payoutStopped === "boolean" ? (
              <div className="grid gap-2 rounded-md border border-border p-3">
                <p className="text-sm">
                  {payoutStopped
                    ? "New payouts are paused for this business."
                    : "Payout approval is enabled for this business."}
                </p>
                {isOwner && (!payoutStopped || providerCanSend) ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      stop.mutate({ ...scope, stopped: !payoutStopped })
                    }
                  >
                    {payoutStopped
                      ? "Allow payout approvals"
                      : "Pause new payouts"}
                  </Button>
                ) : null}
              </div>
            ) : null}
            {providerCanSend && financeLink ? (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void setParams({
                    financeSheet: "money",
                    moneyFromId: financeLink.account.id,
                    bankView: null,
                    bankProvider: null,
                    bankConnectionId: null,
                    bankPayoutId: null,
                    bankDraftId: null,
                    bankDraftMoneyKind: null,
                  })
                }
              >
                Move money from {financeLink.account.name}
              </Button>
            ) : null}
            {providerCanSend &&
            (hasLink.isPending ||
              (canReadFinanceSource && source.isPending)) ? (
              <output className="text-sm">Checking Finance link…</output>
            ) : null}
            {hasLink.data?.linked && !canUseFinance ? (
              <FormFeedback appearance="dashboard">
                This funding account is linked to Finance and requires Finance
                access to send a payout.
              </FormFeedback>
            ) : assistantDraft && hasLink.data?.linked ? (
              <FormFeedback appearance="dashboard">
                This funding account now has a Finance link. Go back to choose a
                payment purpose.
              </FormFeedback>
            ) : null}
            {canPrepare && !assistantDraft?.payout ? (
              <form
                className="grid gap-3"
                onSubmit={(event) => {
                  event.preventDefault()
                  void prepare()
                }}
              >
                {assistantDraft?.payee ? (
                  <p className="text-sm text-muted-foreground">
                    Draft payee {assistantDraft.payee}. Enter their bank details
                    below.
                  </p>
                ) : null}
                <ConnectedPayoutRecipientFields
                  {...scope}
                  recipient={recipient}
                  onChange={setRecipient}
                  disabled={busy}
                />
                <ControlField label="Amount">
                  <MoneyInput
                    currencyCode="NGN"
                    disabled={busy}
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                  />
                </ControlField>
                <ControlField label="Description (optional)">
                  <Input
                    maxLength={96}
                    disabled={busy}
                    value={narration}
                    onChange={(event) => setNarration(event.target.value)}
                  />
                </ControlField>
                <Button type="submit" disabled={busy || !bankCode}>
                  {preparing ? "Verifying recipient…" : "Review payout"}
                </Button>
              </form>
            ) : null}
            <section aria-label="Recent payouts" className="grid gap-2">
              <h3 className="text-sm font-medium">Recent payouts</h3>
              {history.isPending ? <p className="text-sm">Loading…</p> : null}
              {history.error ? (
                <FormFeedback appearance="dashboard">
                  {history.error.message}
                </FormFeedback>
              ) : null}
              {history.data?.length === 0 ? (
                <p className="text-sm text-muted-foreground">No payouts yet.</p>
              ) : null}
              {history.data?.map((item) => {
                const accountingStatus = connectedPayoutAccountingStatus(item)
                return (
                  <button
                    type="button"
                    key={item.id}
                    onClick={() => setPayoutId(item.id)}
                    className="flex justify-between gap-3 rounded-md border border-border p-3 text-left text-sm"
                  >
                    <span className="grid">
                      <b>{item.accountName}</b>
                      <span className="text-muted-foreground">
                        {statusLabels[item.status]}
                      </span>
                      {accountingStatus ? (
                        <span className="text-muted-foreground">
                          {accountingStatus}
                        </span>
                      ) : null}
                    </span>
                    <span className="tabular-nums">
                      {formatFinanceMoney(item.amountMinor, "NGN")}
                    </span>
                  </button>
                )
              })}
            </section>
          </>
        )}
        {notice ? (
          <p role="status" className="text-sm text-muted-foreground">
            {notice}
          </p>
        ) : null}
        {failure ? (
          <FormFeedback appearance="dashboard">{failure}</FormFeedback>
        ) : null}
      </div>
    </SheetFrame>
  )
}
