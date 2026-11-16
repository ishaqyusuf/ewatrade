"use client"

import { FormFeedback } from "@/components/forms/form-feedback"
import { SheetFrame } from "@/components/sheets/sheet-frame"
import { useTRPC, useTRPCClient } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { Button, ControlField, Input, MoneyInput } from "@ewatrade/ui"
import {
  formatFinanceMoney,
  parseFinanceMoney,
} from "@ewatrade/utils/finance-money"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useRef, useState } from "react"
import {
  type BankConnection,
  PROVIDERS,
  maskedNumber,
} from "./connected-banking-model"
import { DetailRows } from "./connected-banking-parts"

type Payout = RouterOutputs["connectedBanking"]["payout"]["get"]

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

const canReconcile = (status: Payout["status"]) =>
  status === "SUBMITTING" ||
  status === "PENDING" ||
  status === "AWAITING_PROVIDER_AUTHORIZATION" ||
  status === "UNKNOWN" ||
  status === "SUCCEEDED_UNPOSTED"

export function ConnectedPayouts({
  connection,
  isOwner,
  onBack,
}: {
  connection: BankConnection
  isOwner: boolean
  onBack: () => void
}) {
  const trpc = useTRPC()
  const client = useTRPCClient()
  const [payoutId, setPayoutId] = useState<string | null>(null)
  const [bankCode, setBankCode] = useState("")
  const [accountNumber, setAccountNumber] = useState("")
  const [amount, setAmount] = useState("")
  const [narration, setNarration] = useState("")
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
  const history = useQuery(
    trpc.connectedBanking.payout.list.queryOptions({
      connectionId: connection.id,
    }),
  )
  const control = useQuery(trpc.connectedBanking.payout.control.queryOptions())
  const stop = useMutation(
    trpc.connectedBanking.payout.setStopped.mutationOptions({
      onSettled: () => control.refetch(),
    }),
  )
  const detail = useQuery(
    trpc.connectedBanking.payout.get.queryOptions(
      { payoutId: payoutId ?? "" },
      { enabled: Boolean(payoutId) },
    ),
  )
  const banks = useMutation(
    trpc.connectedBanking.payout.banks.mutationOptions(),
  )
  const refresh = async () => {
    await history.refetch()
    if (payoutId) await detail.refetch()
  }
  const approve = useMutation(
    trpc.connectedBanking.payout.approve.mutationOptions({
      onSettled: refresh,
    }),
  )
  const reconcile = useMutation(
    trpc.connectedBanking.payout.reconcile.mutationOptions({
      onSuccess: ({ reconciliation }) => {
        setNotice(
          reconciliation === "SOURCE_UNAVAILABLE"
            ? "Reconnect the same funding account to check this payout."
            : reconciliation === "NOT_DUE"
              ? "No new status yet. Try again shortly."
              : null,
        )
      },
      onSettled: refresh,
    }),
  )
  const provider = PROVIDERS[connection.provider]
  const payout = detail.data
  const canAuthorizeMonnify = Boolean(
    payout?.canAuthorizeProvider &&
      connection.readiness.payoutProviderAuthorization &&
      payout.connectionId === connection.id &&
      payout.connectionVersion === connection.connectionVersion,
  )
  const payoutStopped = control.data?.stopped
  const busy =
    preparing ||
    authorizingProvider ||
    approve.isPending ||
    reconcile.isPending ||
    stop.isPending
  const failure =
    error ??
    approve.error?.message ??
    reconcile.error?.message ??
    stop.error?.message ??
    detail.error?.message
  const canPrepare =
    connection.status === "CONNECTED" && connection.readiness.payouts

  async function prepare() {
    if (pendingReview.current || !canPrepare) return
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
      })
      request.current = null
      setAccountNumber("")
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
        label: payoutId ? "Payouts" : "Account details",
        onClick: () => {
          if (busy) return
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
              ((payout.status === "REVIEWED" &&
                !payout.expired &&
                payout.feeLimitMinor !== null &&
                canPrepare) ||
                payout.status === "APPROVED") ? (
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
            </>
          ) : detail.isPending ? (
            <p className="text-sm">Loading payout…</p>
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
                {isOwner && (!payoutStopped || canPrepare) ? (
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
            {canPrepare ? (
              <form
                className="grid gap-3"
                onSubmit={(event) => {
                  event.preventDefault()
                  void prepare()
                }}
              >
                {banks.data ? (
                  <ControlField label="Recipient bank">
                    <select
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      value={bankCode}
                      disabled={busy}
                      onChange={(event) => setBankCode(event.target.value)}
                    >
                      <option value="">Choose bank</option>
                      {banks.data.map((bank) => (
                        <option key={bank.code} value={bank.code}>
                          {bank.name}
                        </option>
                      ))}
                    </select>
                  </ControlField>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={banks.isPending}
                    onClick={() => banks.mutate(scope)}
                  >
                    {banks.isPending ? "Loading banks…" : "Load banks"}
                  </Button>
                )}
                {banks.error ? (
                  <FormFeedback appearance="dashboard">
                    {banks.error.message}
                  </FormFeedback>
                ) : null}
                <ControlField label="Recipient account number">
                  <Input
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={10}
                    disabled={busy}
                    value={accountNumber}
                    onChange={(event) => setAccountNumber(event.target.value)}
                  />
                </ControlField>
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
                <Button type="submit" disabled={busy || !banks.data}>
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
              {history.data?.map((item) => (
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
                  </span>
                  <span className="tabular-nums">
                    {formatFinanceMoney(item.amountMinor, "NGN")}
                  </span>
                </button>
              ))}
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
