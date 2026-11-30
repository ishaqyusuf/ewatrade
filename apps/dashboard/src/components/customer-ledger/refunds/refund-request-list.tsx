"use client"
import { errorCode } from "@/components/business-banking/business-banking-model"
import { FilterPills } from "@/components/inventory/filter-pills"
import { useTRPC } from "@/trpc/client"
import { Alert, AlertDescription, Badge, Button, cn } from "@ewatrade/ui"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { MoneyReceive01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useQuery } from "@tanstack/react-query"
import Link from "next/link"
import { useState } from "react"
import { formatLedgerDate } from "../types"
import {
  REFUND_STATUSES,
  type RefundRequestRow,
  type RefundStatus,
  refundReviewLabel,
  refundStatus,
  refundStatusWords,
} from "./refund-model"

const FILTERS = [
  { id: "all", label: "All" },
  ...REFUND_STATUSES.map((status) => ({
    id: status,
    label: refundStatusWords[status].pill,
  })),
]

const surface =
  "overflow-hidden rounded-[var(--ui-radius-surface)] border border-border bg-card"

/** Chip colours by money state; "More details needed" reads as to review. */
const TONE: Record<string, string> = {
  review: "bg-[var(--warning)] text-[var(--warning-foreground)]",
  held: "bg-[var(--info)] text-[var(--info-foreground)]",
  done: "bg-[var(--success)] text-[var(--success-foreground)]",
  closed: "bg-[var(--neutral)] text-[var(--neutral-foreground)]",
}

/**
 * Refund requests, oldest first, without destinations (the list never
 * carries bank details). One customer account when `accountId` is given;
 * `quiet` shows nothing until that account has a request (errors still show).
 */
export function RefundRequestList({
  accountId,
  status,
  selectedId,
  showCustomer,
  quiet = false,
  busy = false,
  onStatusChange,
  onOpen,
}: {
  accountId?: string
  status: RefundStatus | null
  selectedId: string | null
  showCustomer: boolean
  quiet?: boolean
  /** A refund change is saving: selection, filter and paging wait. */
  busy?: boolean
  onStatusChange: (status: RefundStatus | null) => void
  onOpen: (requestId: string) => void
}) {
  const trpc = useTRPC()
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined])
  const query = useQuery(
    trpc.customerLedger.refundRequests.queryOptions(
      {
        accountId,
        status: status ?? undefined,
        cursor: cursors.at(-1),
        limit: 20,
      },
      { retry: false },
    ),
  )
  const code = query.isError ? errorCode(query.error) : null
  if (
    quiet &&
    !query.isError &&
    !status &&
    cursors.length === 1 &&
    (query.isPending || query.data?.requests.length === 0)
  )
    return null
  return (
    <section className="grid gap-3">
      {quiet ? <h2 className="text-lg font-medium">Refund requests</h2> : null}
      {!status &&
      cursors.length === 1 &&
      query.isSuccess &&
      query.data.requests.length === 0 ? null : (
        <FilterPills
          label="Refund status"
          options={FILTERS}
          value={status ?? "all"}
          onChange={(value) => {
            if (busy) return
            setCursors([undefined])
            onStatusChange(refundStatus(value))
          }}
        />
      )}
      {query.isPending ? (
        <RequestsLoading />
      ) : query.isError ? (
        <Alert appearance="dashboard" variant="destructive">
          <AlertDescription>
            {code === "FORBIDDEN"
              ? "Only owners and admins can manage customer refunds."
              : `Couldn’t load refund requests. ${query.error.message}`}
          </AlertDescription>
          {code === "FORBIDDEN" ? null : (
            <Button variant="outline" onClick={() => void query.refetch()}>
              Try again
            </Button>
          )}
        </Alert>
      ) : query.data.requests.length === 0 ? (
        status ? (
          <div
            className={`${surface} grid justify-items-center gap-3 px-6 py-12 text-center`}
          >
            <h3 className="text-lg font-medium">No requests here</h3>
            <p className="max-w-sm text-muted-foreground">
              None are {refundStatusWords[status].label.toLowerCase()}.
            </p>
            <Button variant="outline" onClick={() => onStatusChange(null)}>
              Show all
            </Button>
          </div>
        ) : (
          <div
            className={`${surface} grid justify-items-center gap-3 px-6 py-16 text-center`}
          >
            <span className="grid size-12 place-items-center rounded-xl bg-muted text-muted-foreground">
              <HugeiconsIcon
                icon={MoneyReceive01Icon}
                className="size-6"
                aria-hidden="true"
              />
            </span>
            <h3 className="text-lg font-medium">No refund requests yet</h3>
            <p className="max-w-sm text-muted-foreground">
              When a customer asks for paid-ahead money back, record it from
              their statement in Customers.
            </p>
            <Button variant="outline" render={<Link href="/customers" />}>
              Open Customers
            </Button>
          </div>
        )
      ) : (
        <>
          <ul className={`${surface} divide-y divide-border`}>
            {query.data.requests.map((request) => (
              <li key={request.id}>
                <RequestRow
                  request={request}
                  selected={request.id === selectedId}
                  disabled={busy}
                  showCustomer={showCustomer}
                  onOpen={() => onOpen(request.id)}
                />
              </li>
            ))}
          </ul>
          {quiet ? null : (
            <p className="text-sm text-muted-foreground">
              New requests start from a customer’s statement in{" "}
              <Link
                href="/customers"
                className="text-[var(--link)] underline-offset-4 hover:underline"
              >
                Customers
              </Link>
              .
            </p>
          )}
        </>
      )}
      {query.isSuccess && (cursors.length > 1 || query.data.nextCursor) ? (
        <div className="flex gap-2">
          <Button
            variant="outline"
            disabled={cursors.length === 1 || query.isFetching || busy}
            onClick={() => setCursors((value) => value.slice(0, -1))}
          >
            Earlier
          </Button>
          <Button
            variant="outline"
            disabled={!query.data.nextCursor || query.isFetching || busy}
            onClick={() =>
              setCursors((value) => [
                ...value,
                query.data?.nextCursor ?? undefined,
              ])
            }
          >
            Later
          </Button>
        </div>
      ) : null}
    </section>
  )
}

function RequestRow({
  request,
  selected,
  disabled,
  showCustomer,
  onOpen,
}: {
  request: RefundRequestRow
  selected: boolean
  disabled: boolean
  showCustomer: boolean
  onOpen: () => void
}) {
  const state = refundStatus(request.status)
  const tone = state ? TONE[refundStatusWords[state].tone] : TONE.closed
  return (
    <button
      type="button"
      aria-current={selected ? "true" : undefined}
      disabled={disabled}
      className={cn(
        "flex min-h-[72px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--hover)] active:bg-[var(--hover)] disabled:cursor-not-allowed disabled:opacity-60",
        selected && "bg-[var(--hover)]",
      )}
      onClick={onOpen}
    >
      <span className="grid min-w-0 gap-0.5">
        {showCustomer ? (
          <span className="truncate font-medium">{request.customerName}</span>
        ) : null}
        <span
          className={cn(
            "truncate",
            showCustomer ? "text-sm text-muted-foreground" : "font-medium",
          )}
        >
          {request.reason}
        </span>
        <span className="truncate text-sm text-muted-foreground">
          {formatLedgerDate(request.createdAt)} · {request.requestedByName}
        </span>
      </span>
      <span className="grid shrink-0 justify-items-end gap-1">
        <span className="font-semibold tabular-nums">
          {formatFinanceMoney(request.amountMinor, request.currencyCode)}
        </span>
        <Badge className={cn("border-0 text-sm", tone)}>
          {refundReviewLabel(request)}
        </Badge>
      </span>
    </button>
  )
}

function RequestsLoading() {
  return (
    <div
      className={surface}
      aria-busy="true"
      aria-label="Loading refund requests"
    >
      {[0, 1, 2].map((key) => (
        <div
          key={key}
          className="flex min-h-[72px] items-center gap-3 border-border px-4 not-first:border-t"
        >
          <span className="grid flex-1 gap-2">
            <span className="h-4 w-40 max-w-full animate-pulse rounded bg-muted" />
            <span className="h-3 w-56 max-w-full animate-pulse rounded bg-muted" />
          </span>
          <span className="h-7 w-24 animate-pulse rounded-full bg-muted" />
        </div>
      ))}
    </div>
  )
}
