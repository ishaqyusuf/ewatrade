"use client"

import { FormFeedback } from "@/components/forms/form-feedback"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { Button } from "@ewatrade/ui"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { connectedPayoutAccountingStatus } from "./connected-payout-accounting-status"
import {
  PROVIDERS,
  formatReadTime,
  maskedNumber,
} from "./connected-banking-model"
import {
  useBankingActor,
  useConnectedBankingAvailability,
} from "./use-connected-banking"

type ReviewPage = RouterOutputs["connectedBanking"]["payout"]["financeReview"]
type ReviewItem = ReviewPage["items"][number]
type Cursor = NonNullable<ReviewPage["nextCursor"]>

const payoutState: Record<
  Extract<ReviewItem, { kind: "PAYOUT" }>["status"],
  string
> = {
  REVIEWED: "Ready for review",
  APPROVED: "Approved",
  SUBMITTING: "Submitting",
  PENDING: "Pending at provider",
  AWAITING_PROVIDER_AUTHORIZATION: "Provider authorization required",
  UNKNOWN: "Provider outcome unconfirmed",
  SUCCEEDED_UNPOSTED: "Sent",
  FAILED: "Failed at provider",
  REVERSED_UNPOSTED: "Reversed",
  BLOCKED: "Stopped before submission",
}

const collectionReasons: Record<string, string> = {
  CHECKOUT_UNCONFIRMED: "Checkout creation unconfirmed",
  PROVIDER_REVERSAL: "Provider reported a reversal",
  INVALID_PROVIDER_EVIDENCE: "Provider details need review",
  AMOUNT_MISMATCH: "Received amount differs from the order payment",
  PAYMENT_OUTSIDE_ORDER_WINDOW: "Payment arrived outside the order window",
  ORDER_UNAVAILABLE: "The order can no longer accept this payment",
  OUTSTANDING_BALANCE_CHANGED: "The order balance changed",
  ANOTHER_PAYMENT_OPEN: "Another payment is open on this order",
  REFERENCE_ALREADY_CONSUMED: "This provider payment was already used",
}

function FinanceReviewRow({ item }: { item: ReviewItem }) {
  const providerName = PROVIDERS[item.provider].name
  const amount = formatFinanceMoney(item.amountMinor, item.currencyCode)
  const payout = item.kind === "PAYOUT"
  const time = payout
    ? (item.reversedAt ??
      item.settledAt ??
      item.lastObservedAt ??
      item.createdAt)
    : (item.observedPaidAt ?? item.createdAt)
  const description = payout
    ? payoutState[item.status]
    : (collectionReasons[item.reviewReason ?? ""] ?? "Payment needs review")
  const financeStatus = payout ? connectedPayoutAccountingStatus(item) : null

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium">
          {payout ? "Payout" : `Order ${item.orderNumber}`} · {providerName}
          {item.environment === "TEST" ? " · Test" : ""}
        </p>
        <p className="text-sm">{description}</p>
        {financeStatus ? (
          <p className="text-sm text-muted-foreground">{financeStatus}</p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          {item.accountSuffix
            ? `${payout ? "Recipient" : "Account"} ${maskedNumber(item.accountSuffix)} · `
            : ""}
          {formatReadTime(time)}
        </p>
      </div>
      <div className="text-right tabular-nums">
        <p className="text-sm font-medium">{amount}</p>
        {payout && item.providerFeeMinor !== null ? (
          <p className="text-xs text-muted-foreground">
            Fee {formatFinanceMoney(item.providerFeeMinor, item.currencyCode)}
          </p>
        ) : null}
        {!payout &&
        item.observedAmountMinor !== null &&
        item.observedAmountMinor !== item.amountMinor ? (
          <p className="text-xs text-muted-foreground">
            Reported{" "}
            {formatFinanceMoney(item.observedAmountMinor, item.currencyCode)}
          </p>
        ) : null}
      </div>
    </li>
  )
}

export function ConnectedPayoutFinanceReview() {
  const trpc = useTRPC()
  const { enabled } = useConnectedBankingAvailability()
  const actor = useBankingActor(enabled)
  const [open, setOpen] = useState(false)
  const [pages, setPages] = useState<Cursor[]>([])
  const cursor = pages.at(-1)
  const page = useQuery(
    trpc.connectedBanking.payout.financeReview.queryOptions(
      cursor ? { cursor } : {},
      {
        enabled: enabled && actor.canRefresh && open,
        retry: false,
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
    ),
  )
  if (!enabled || !actor.canRefresh) return null

  const next = page.data?.nextCursor
  return (
    <details
      className="rounded-xl border border-border px-4"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer py-3 text-sm font-medium">
        Connected activity for Finance review
      </summary>
      {open ? (
        <div className="pb-4" aria-busy={page.isFetching}>
          {page.isPending ? (
            <p className="text-sm text-muted-foreground">Loading items…</p>
          ) : null}
          {page.isError ? (
            <FormFeedback appearance="dashboard">
              Finance review could not load.
            </FormFeedback>
          ) : null}
          {page.isSuccess && !page.data.items.length ? (
            <p className="text-sm text-muted-foreground">No items to review.</p>
          ) : null}
          {page.isSuccess && page.data.items.length ? (
            <ul className="divide-y divide-border border-y border-border">
              {page.data.items.map((item) => (
                <FinanceReviewRow key={`${item.kind}:${item.id}`} item={item} />
              ))}
            </ul>
          ) : null}
          {cursor || next || page.isError ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {cursor ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page.isFetching}
                  onClick={() => setPages((current) => current.slice(0, -1))}
                >
                  Newer items
                </Button>
              ) : null}
              {next ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page.isFetching}
                  onClick={() => setPages((current) => [...current, next])}
                >
                  Older items
                </Button>
              ) : null}
              {page.isError ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page.isFetching}
                  onClick={() => void page.refetch()}
                >
                  Try again
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </details>
  )
}
