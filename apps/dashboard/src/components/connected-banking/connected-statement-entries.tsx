"use client"

import { FormFeedback } from "@/components/forms/form-feedback"
import { SheetFrame } from "@/components/sheets/sheet-frame"
import { useTRPC } from "@/trpc/client"
import { Button, Input } from "@ewatrade/ui"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { useMutation, useQuery } from "@tanstack/react-query"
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
  const [review, setReview] = useState<{
    id: string
    purpose: string
    reviewed: boolean
    expectedUpdatedAt: Date | null
  } | null>(null)
  const statement = useQuery(
    trpc.connectedBanking.statementEntries.queryOptions({
      connectionId: connection.id,
      connectionVersion: connection.connectionVersion,
      cursor: cursors.at(-1),
    }),
  )
  const result = statement.data
  const next = result?.nextCursor
  const annotation = useMutation(
    trpc.connectedBanking.annotateStatementEntry.mutationOptions({
      onSuccess: async () => {
        setReview(null)
        await statement.refetch()
      },
    }),
  )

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
                <li key={entry.id} className="grid gap-3 py-3 text-sm">
                  <div className="flex justify-between gap-3">
                    <div>
                      <p>
                        {entry.direction === "CREDIT"
                          ? "Money in"
                          : "Money out"}
                      </p>
                      <p className="text-muted-foreground">
                        {formatReadTime(entry.occurredAt)}
                      </p>
                      {entry.purpose ? (
                        <p className="break-words">{entry.purpose}</p>
                      ) : null}
                      {entry.reviewedAt ? (
                        <p className="text-muted-foreground">Reviewed</p>
                      ) : null}
                      {entry.evidenceConflictAt ||
                      entry.identityStrength === "PROVISIONAL" ? (
                        <p className="text-muted-foreground">
                          Needs evidence review
                        </p>
                      ) : null}
                    </div>
                    <p className="tabular-nums">
                      {formatFinanceMoney(
                        entry.amountMinor,
                        entry.currencyCode,
                      )}
                    </p>
                  </div>
                  {review?.id === entry.id ? (
                    <form
                      className="grid gap-2"
                      onSubmit={(event) => {
                        event.preventDefault()
                        annotation.mutate({
                          connectionId: connection.id,
                          connectionVersion: connection.connectionVersion,
                          entryId: review.id,
                          purpose: review.purpose.trim() || null,
                          reviewed: review.reviewed,
                          expectedUpdatedAt: review.expectedUpdatedAt,
                        })
                      }}
                    >
                      <label className="grid gap-1">
                        Purpose
                        <Input
                          maxLength={200}
                          value={review.purpose}
                          onChange={(event) =>
                            setReview({
                              ...review,
                              purpose: event.target.value,
                            })
                          }
                        />
                      </label>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={review.reviewed}
                          onChange={(event) =>
                            setReview({
                              ...review,
                              reviewed: event.target.checked,
                            })
                          }
                        />
                        Mark as reviewed
                      </label>
                      {annotation.error ? (
                        <FormFeedback appearance="dashboard">
                          {annotation.error.message}
                        </FormFeedback>
                      ) : null}
                      <div className="flex gap-2">
                        <Button
                          type="submit"
                          size="sm"
                          disabled={annotation.isPending}
                        >
                          Save review
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={annotation.isPending}
                          onClick={() => setReview(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <Button
                      className="justify-self-start"
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={annotation.isPending}
                      onClick={() => {
                        annotation.reset()
                        setReview({
                          id: entry.id,
                          purpose: entry.purpose ?? "",
                          reviewed: Boolean(entry.reviewedAt),
                          expectedUpdatedAt: entry.annotationUpdatedAt,
                        })
                      }}
                    >
                      {entry.purpose || entry.reviewedAt
                        ? "Edit review"
                        : "Review transaction"}
                    </Button>
                  )}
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
