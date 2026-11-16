import { FormFeedback } from "@/components/forms/form-feedback"
import { getDataCacheGeneration, useTRPCClient } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { Button } from "@ewatrade/ui"
import { useEffect, useRef, useState } from "react"
import {
  type BankConnection,
  PROVIDERS,
  formatReadTime,
} from "./connected-banking-model"

type ActivityPage = Extract<
  RouterOutputs["connectedBanking"]["listTransactions"],
  { status: "AVAILABLE" }
>
type ActivityState = {
  transactions: ActivityPage["transactions"]
  fetchedAt: Date | null
  nextCursor: string | null
  loading: boolean
  error: string | null
}

const emptyActivity: ActivityState = {
  transactions: [],
  fetchedAt: null,
  nextCursor: null,
  loading: false,
  error: null,
}

/** Statements stay in the open account view and outside the browser query cache. */
export function useConnectedBankingActivity(connection: BankConnection) {
  const client = useTRPCClient()
  const request = useRef<AbortController | null>(null)
  const [activity, setActivity] = useState<ActivityState | null>(null)
  const provider = PROVIDERS[connection.provider].short

  useEffect(() => () => request.current?.abort(), [])

  async function load(cursor?: string) {
    if (request.current) return
    const controller = new AbortController()
    const generation = getDataCacheGeneration()
    request.current = controller
    setActivity((current) => ({
      ...(cursor && current ? current : emptyActivity),
      loading: true,
      error: null,
    }))
    const currentRequest = () =>
      !controller.signal.aborted && generation === getDataCacheGeneration()

    try {
      const page = await client.connectedBanking.listTransactions.mutate(
        {
          connectionId: connection.id,
          connectionVersion: connection.connectionVersion,
          cursor,
        },
        { signal: controller.signal },
      )
      if (!currentRequest()) return
      setActivity((current) => {
        if (!current) return null
        if (page.status !== "AVAILABLE")
          return {
            ...current,
            loading: false,
            error:
              page.status === "BUSY"
                ? "Transactions are already loading for this account. Try again shortly."
                : `${provider} couldn’t load this page. Try again.`,
          }
        const transactions = new Map(
          current.transactions.map((row) => [row.id, row]),
        )
        for (const row of page.transactions) transactions.set(row.id, row)
        return {
          transactions: [...transactions.values()],
          fetchedAt: page.fetchedAt,
          nextCursor: page.nextCursor,
          loading: false,
          error: null,
        }
      })
    } catch (error) {
      if (!currentRequest()) return
      setActivity({
        ...emptyActivity,
        error:
          error instanceof Error
            ? error.message
            : "Couldn’t load transactions.",
      })
    } finally {
      if (request.current === controller) request.current = null
    }
  }

  function close() {
    request.current?.abort()
    request.current = null
    setActivity(null)
  }

  return { activity, load, close }
}

const wholeNaira = new Intl.NumberFormat("en-NG")

function formatActivityAmount(minor: string, direction: "CREDIT" | "DEBIT") {
  const value = BigInt(minor)
  const fraction = (value % 100n).toString().padStart(2, "0")
  return `${direction === "CREDIT" ? "+" : "−"}₦${wholeNaira.format(value / 100n)}.${fraction}`
}

export function ConnectedAccountActivity({
  activity,
  onLoad,
}: { activity: ActivityState; onLoad: (cursor?: string) => void }) {
  const { transactions, fetchedAt, nextCursor, loading, error } = activity
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        Last 30 days{fetchedAt ? ` · Read ${formatReadTime(fetchedAt)}` : ""}
      </p>
      {error ? (
        <FormFeedback appearance="dashboard">{error}</FormFeedback>
      ) : null}
      {loading ? (
        <output className="text-sm">Loading transactions…</output>
      ) : null}
      {!loading && !error && !transactions.length ? (
        <p className="text-sm text-muted-foreground">
          {nextCursor
            ? "This page has no posted transactions."
            : "No transactions found in the last 30 days."}
        </p>
      ) : null}
      {transactions.length ? (
        <ul className="divide-y divide-border border-y border-border">
          {transactions.map((row) => (
            <li
              key={row.id}
              className="flex items-start justify-between gap-4 py-3"
            >
              <div className="min-w-0">
                <p className="break-words text-sm font-medium">
                  {row.narration ??
                    (row.direction === "CREDIT" ? "Money in" : "Money out")}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatReadTime(row.occurredAt)}
                </p>
              </div>
              <p className="shrink-0 text-sm tabular-nums">
                {formatActivityAmount(row.amountMinor, row.direction)}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
      {error || nextCursor ? (
        <Button
          type="button"
          variant="outline"
          className="justify-self-start"
          disabled={loading}
          onClick={() => onLoad(nextCursor ?? undefined)}
        >
          {error ? "Retry" : "Load more"}
        </Button>
      ) : null}
    </div>
  )
}
