"use client"

import { formatFinanceDate } from "@/components/finance/format-date"
import { FormFeedback } from "@/components/forms/form-feedback"
import { SheetFrame } from "@/components/sheets/sheet-frame"
import { useTRPC } from "@/trpc/client"
import { Button, Input, RadioGroup, RadioGroupItem } from "@ewatrade/ui"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useState } from "react"
import {
  type BankConnection,
  PROVIDERS,
  formatReadTime,
} from "./connected-banking-model"

type StatementScope = { connectionId: string; connectionVersion: number }

export function ConnectedStatementEntries({
  connection,
  onBack,
}: {
  connection: BankConnection
  onBack: () => void
}) {
  const trpc = useTRPC()
  const scope: StatementScope = {
    connectionId: connection.id,
    connectionVersion: connection.connectionVersion,
  }
  const [cursors, setCursors] = useState<string[]>([])
  const [matchEntryId, setMatchEntryId] = useState<string | null>(null)
  const [review, setReview] = useState<{
    id: string
    purpose: string
    reviewed: boolean
    expectedUpdatedAt: Date | null
  } | null>(null)
  const statement = useQuery(
    trpc.connectedBanking.statementEntries.queryOptions(
      { ...scope, cursor: cursors.at(-1) },
      {
        gcTime: 0,
        staleTime: 0,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        trpc: { abortOnUnmount: true },
      },
    ),
  )
  const result = statement.isFetchedAfterMount ? statement.data : undefined
  const next = result?.nextCursor
  const annotation = useMutation(
    trpc.connectedBanking.annotateStatementEntry.mutationOptions({
      onSuccess: async () => {
        setReview(null)
        await statement.refetch()
      },
    }),
  )
  const match = useMutation(
    trpc.connectedBanking.finance.matchStatementDebit.mutationOptions({
      retry: false,
      networkMode: "always",
      onSuccess: async () => {
        await statement.refetch()
        setMatchEntryId(null)
      },
    }),
  )
  const editing = !!review || !!matchEntryId

  return (
    <SheetFrame
      title="Saved statement activity"
      description={PROVIDERS[connection.provider].name}
      back={{
        label: "Transactions",
        onClick: () => {
          if (!match.isPending) onBack()
        },
      }}
      closeDisabled={match.isPending}
    >
      {!result && (statement.isPending || statement.isFetching) ? (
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
                      {entry.financeMatch ? (
                        <p className="text-muted-foreground">
                          {entry.financeMatch.needsReview
                            ? "Finance match needs review"
                            : "Matched to Finance payment"}
                        </p>
                      ) : null}
                      {!entry.financeMatch?.needsReview &&
                      (entry.evidenceConflictAt ||
                        entry.identityStrength === "PROVISIONAL") ? (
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
                  {matchEntryId === entry.id ? (
                    <StatementPaymentMatch
                      scope={scope}
                      entryId={entry.id}
                      pending={match.isPending}
                      error={match.error?.message}
                      onConfirm={(paymentId, expectedLinkRevision) => {
                        match.mutate({
                          ...scope,
                          entryId: entry.id,
                          paymentId,
                          expectedLinkRevision,
                        })
                      }}
                      onRefresh={() => match.reset()}
                      onClose={() => {
                        setMatchEntryId(null)
                        void statement.refetch()
                      }}
                    />
                  ) : review?.id === entry.id ? (
                    <form
                      className="grid gap-2"
                      onSubmit={(event) => {
                        event.preventDefault()
                        annotation.mutate({
                          ...scope,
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
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={editing}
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
                      {entry.canMatchFinancePayment && !entry.financeMatch ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={editing}
                          onClick={() => {
                            match.reset()
                            setMatchEntryId(entry.id)
                          }}
                        >
                          Match Finance payment
                        </Button>
                      ) : null}
                    </div>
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
                  disabled={editing}
                  onClick={() => setCursors((current) => current.slice(0, -1))}
                >
                  Previous page
                </Button>
              ) : null}
              {next ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={editing}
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

function StatementPaymentMatch({
  scope,
  entryId,
  pending,
  error,
  onConfirm,
  onRefresh,
  onClose,
}: {
  scope: StatementScope
  entryId: string
  pending: boolean
  error?: string
  onConfirm: (paymentId: string, expectedLinkRevision: number) => void
  onRefresh: () => void
  onClose: () => void
}) {
  const trpc = useTRPC()
  const [paymentId, setPaymentId] = useState("")
  const [cursors, setCursors] = useState<string[]>([])
  const candidates = useQuery(
    trpc.connectedBanking.finance.statementMatchCandidates.queryOptions(
      { ...scope, entryId, cursor: cursors.at(-1) },
      {
        retry: false,
        networkMode: "always",
        gcTime: 0,
        refetchOnMount: "always",
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        trpc: { abortOnUnmount: true },
      },
    ),
  )
  const result =
    candidates.isSuccess && candidates.isFetchedAfterMount
      ? candidates.data
      : undefined
  const selected = result?.candidates.find((item) => item.paymentId === paymentId)
  const revision = result?.linkRevision
  const nextCursor = result?.nextCursor
  const feedback = error ?? candidates.error?.message

  return (
    <div className="grid gap-2">
      {feedback ? (
        <FormFeedback appearance="dashboard">{feedback}</FormFeedback>
      ) : null}
      {candidates.isFetching ? (
        <p role="status" className="text-muted-foreground">
          Checking existing Finance payments…
        </p>
      ) : result?.match ? (
        <p>
          Matched to {result.match.description} · Entry {result.match.sequence}
        </p>
      ) : result?.candidates.length ? (
        <RadioGroup
          aria-label="Existing Finance payment"
          value={paymentId}
          disabled={pending || !!error}
          onValueChange={(value) => {
            if (typeof value === "string") setPaymentId(value)
          }}
        >
          {result.candidates.map((item) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: the radio is the label's child
            <label
              key={item.paymentId}
              className="flex cursor-pointer items-start gap-2.5 border border-border px-3 py-2 text-sm has-data-checked:border-foreground"
            >
              <RadioGroupItem value={item.paymentId} className="mt-0.5" />
              <span className="grid gap-0.5">
                <span className="font-medium">{item.description}</span>
                <span className="text-xs text-muted-foreground">
                  {formatFinanceDate(item.effectiveAt)} · Entry {item.sequence}
                </span>
              </span>
            </label>
          ))}
        </RadioGroup>
      ) : result ? (
        <p className="text-muted-foreground">
          No eligible Finance payment found for this debit.
        </p>
      ) : null}
      {!feedback && !result?.match && (cursors.length > 0 || nextCursor) ? (
        <div className="flex flex-wrap gap-2">
          {cursors.length > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending || candidates.isFetching}
              onClick={() => {
                setPaymentId("")
                setCursors((current) => current.slice(0, -1))
              }}
            >
              Previous payments
            </Button>
          ) : null}
          {nextCursor ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending || candidates.isFetching}
              onClick={() => {
                setPaymentId("")
                setCursors((current) => [...current, nextCursor])
              }}
            >
              More payments
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {result?.candidates.length &&
        typeof revision === "number" &&
        !feedback ? (
          <Button
            type="button"
            size="sm"
            disabled={!selected || candidates.isFetching || pending}
            onClick={() => {
              if (selected) onConfirm(selected.paymentId, revision)
            }}
          >
            {pending ? "Matching…" : "Confirm match"}
          </Button>
        ) : null}
        {feedback ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pending || candidates.isFetching}
            onClick={() => {
              setPaymentId("")
              onRefresh()
              if (cursors.length) setCursors([])
              else void candidates.refetch()
            }}
          >
            Refresh payments
          </Button>
        ) : null}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={onClose}
        >
          {result?.match ? "Done" : "Cancel"}
        </Button>
      </div>
    </div>
  )
}
