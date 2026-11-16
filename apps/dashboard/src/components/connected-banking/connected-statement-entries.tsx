"use client"

import { FormFeedback } from "@/components/forms/form-feedback"
import { SheetFrame } from "@/components/sheets/sheet-frame"
import { useTRPC } from "@/trpc/client"
import { Button } from "@ewatrade/ui"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import {
  type BankConnection,
  PROVIDERS,
  formatReadTime,
} from "./connected-banking-model"

export function ConnectedStatementEntries({
  connection,
  onBack,
}: {
  connection: BankConnection
  onBack: () => void
}) {
  const trpc = useTRPC()
  const [cursors, setCursors] = useState<string[]>([])
  const statement = useQuery(
    trpc.connectedBanking.statementEntries.queryOptions({
      connectionId: connection.id,
      connectionVersion: connection.connectionVersion,
      cursor: cursors.at(-1),
    }),
  )
  const result = statement.data
  const next = result?.nextCursor

  return (
    <SheetFrame
      title="Saved statement activity"
      description={PROVIDERS[connection.provider].name}
      back={{ label: "Transactions", onClick: onBack }}
    >
      {statement.isPending ? (
        <p className="text-sm">Loading saved activity…</p>
      ) : null}
      {statement.error ? (
        <FormFeedback appearance="dashboard">
          {statement.error.message}
        </FormFeedback>
      ) : null}
      {result ? (
        <div className="grid gap-3">
          {result.completedThrough ? (
            <p className="text-sm text-muted-foreground">
              Synced through {formatReadTime(result.completedThrough)}
            </p>
          ) : null}
          {result.entries.length ? (
            <ul className="divide-y divide-border">
              {result.entries.map((entry) => (
                <li
                  key={entry.id}
                  className="flex justify-between gap-3 py-3 text-sm"
                >
                  <div>
                    <p>
                      {entry.direction === "CREDIT" ? "Money in" : "Money out"}
                    </p>
                    <p className="text-muted-foreground">
                      {formatReadTime(entry.occurredAt)}
                    </p>
                    {entry.evidenceConflictAt ||
                    entry.identityStrength === "PROVISIONAL" ? (
                      <p className="text-muted-foreground">
                        Needs evidence review
                      </p>
                    ) : null}
                  </div>
                  <p className="tabular-nums">
                    {formatFinanceMoney(entry.amountMinor, entry.currencyCode)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              No saved statement activity yet.
            </p>
          )}
          {cursors.length || next ? (
            <div className="flex gap-2">
              {cursors.length ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCursors((current) => current.slice(0, -1))}
                >
                  Previous page
                </Button>
              ) : null}
              {next ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCursors((current) => [...current, next])}
                >
                  Next page
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </SheetFrame>
  )
}
