"use client"

import { DateRangeControl } from "@/components/date-range-control"
import { ReportHeadlineStrip } from "@/components/reports/report-headline-strip"
import {
  InlineRowCheckbox,
  InlineSelectAllCheckbox,
  InlineSelectionStatus,
  useInlineSelection,
} from "@/components/tables/core"
import { useFinanceParams } from "@/hooks/use-finance-params"
import { useFinanceRangeParams } from "@/hooks/use-finance-range-params"
import { useTRPC } from "@/trpc/client"
import {
  Button,
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@ewatrade/ui"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { financePostingDayStart } from "@ewatrade/utils/finance-posting-date"
import { useQuery } from "@tanstack/react-query"
import { useEffect, useMemo, useState } from "react"
import { formatFinanceDate } from "./format-date"
import { FinanceStatementExport } from "./statement-export"
import type { FinanceBookStatus } from "./types"

export function FinanceAccountStatement({
  book,
  accountId,
}: {
  book: FinanceBookStatus
  accountId: string
}) {
  const start = new Date(book.startsAt).toISOString().slice(0, 10)
  const { from, through, setRange } = useFinanceRangeParams({
    minimum: start,
    statement: true,
  })
  const [version, setVersion] = useState(0)
  return (
    <section className="grid gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <DateRangeControl
          label="Date range"
          start={from}
          end={through}
          min={start}
          onApply={(range) => {
            void setRange(range).then(() => setVersion((value) => value + 1))
          }}
        />
        <Button
          variant="outline"
          onClick={() => setVersion((value) => value + 1)}
        >
          Refresh
        </Button>
      </div>
      <StatementPages
        key={`${book.id}:${accountId}:${from}:${through}:${version}`}
        book={book}
        accountId={accountId}
        from={from}
        through={through}
      />
    </section>
  )
}

function StatementPages({
  book,
  accountId,
  from,
  through,
}: {
  book: FinanceBookStatus
  accountId: string
  from: string
  through: string
}) {
  const trpc = useTRPC()
  const { setParams } = useFinanceParams()
  const [snapshot, setSnapshot] = useState<string>()
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined])
  const query = useQuery(
    trpc.finance.accountActivity.queryOptions(
      {
        bookId: book.id,
        accountId,
        from: financePostingDayStart(from, book.startsAt),
        through: new Date(`${through}T23:59:59.999Z`),
        snapshotSequence: snapshot,
        cursor: cursors.at(-1),
        limit: 30,
      },
      {
        staleTime: Number.POSITIVE_INFINITY,
        refetchOnMount: "always",
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
    ),
  )
  useEffect(() => {
    if (snapshot === undefined && query.data && !query.isFetching)
      setSnapshot(query.data.snapshotSequence)
  }, [query.data, query.isFetching, snapshot])
  // Entry rows only; opening/closing figures stay statement summaries.
  const entryIds = useMemo(
    () => query.data?.items.map((entry) => entry.id) ?? [],
    [query.data],
  )
  const selection = useInlineSelection({
    ids: entryIds,
    scope: String(cursors.at(-1) ?? ""),
    disabled: query.isFetching,
  })
  if (query.isPending) return <output>Loading…</output>
  if (query.isError)
    return (
      <div role="alert">
        <p>{query.error.message}</p>
        <Button onClick={() => void query.refetch()}>Try again</Button>
      </div>
    )
  const statement = query.data
  const money = (value: string) => formatFinanceMoney(value, book.currencyCode)
  return (
    <div className="grid gap-4">
      <ReportHeadlineStrip
        compact
        label="Account statement"
        items={[
          {
            label: "At the start",
            value: money(statement.openingBalanceMinor ?? "0"),
            money: true,
          },
          {
            label: "Money in",
            value: money(statement.debitMinor ?? "0"),
            money: true,
          },
          {
            label: "Money out",
            value: money(statement.creditMinor ?? "0"),
            money: true,
          },
          {
            label: "At the end",
            value: money(statement.closingBalanceMinor ?? "0"),
            money: true,
          },
        ]}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {cursors.length > 1
            ? `Page ${cursors.length} · starts at ${money(statement.pageOpeningBalanceMinor)}`
            : null}
        </p>
        <FinanceStatementExport
          key={statement.snapshotSequence}
          bookId={book.id}
          statement={statement}
        />
      </div>
      <div className="max-md:hidden">
        <InlineSelectionStatus
          selection={selection}
          note="Export includes every entry"
        />
      </div>
      <ul
        aria-label="Money in and out"
        className="divide-y divide-border border-y border-border md:hidden"
      >
        {statement.items.length ? (
          statement.items.map((entry) => {
            const isIn = BigInt(entry.debitMinor) > 0n
            return (
              <li
                key={entry.id}
                className="flex min-h-14 items-center justify-between gap-3 px-4 py-2.5"
              >
                <span className="grid min-w-0 gap-0.5">
                  <span className="break-words">{entry.description}</span>
                  <span className="text-sm text-muted-foreground">
                    {formatFinanceDate(entry.effectiveAt)}
                    {entry.reversalOfId
                      ? " · Undo"
                      : entry.reversedById
                        ? " · Undone"
                        : ""}
                  </span>
                </span>
                <span className="grid shrink-0 justify-items-end gap-0.5">
                  <span
                    className={
                      isIn
                        ? "font-semibold tabular-nums text-[color:var(--success-foreground)]"
                        : "font-semibold tabular-nums"
                    }
                  >
                    {isIn ? "+" : "−"}
                    {money(isIn ? entry.debitMinor : entry.creditMinor)}
                  </span>
                  <span className="text-sm text-muted-foreground tabular-nums">
                    {money(entry.balanceMinor)}
                  </span>
                </span>
              </li>
            )
          })
        ) : (
          <li className="px-4 py-6 text-center text-muted-foreground">
            Nothing recorded in these dates.
          </li>
        )}
      </ul>
      <section
        className="overflow-x-auto directory-ledger border-y border-border max-md:hidden"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users must be able to scroll the wide statement.
        tabIndex={0}
        aria-label="Money in and out"
      >
        <Table className="w-full min-w-[720px] text-sm">
          <TableHeader>
            <TableRow className="border-b border-border text-left">
              <TableHead scope="col" className="w-10 p-3">
                <InlineSelectAllCheckbox
                  selection={selection}
                  label="Select all loaded entries"
                />
              </TableHead>
              <TableHead scope="col" className="p-3">
                Date
              </TableHead>
              <TableHead scope="col" className="p-3">
                Description
              </TableHead>
              <TableHead scope="col" className="p-3 text-right">
                Money in
              </TableHead>
              <TableHead scope="col" className="p-3 text-right">
                Money out
              </TableHead>
              <TableHead scope="col" className="p-3 text-right">
                Balance
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {statement.items.length ? (
              statement.items.map((entry) => (
                <TableRow
                  key={entry.id}
                  className="border-b border-border last:border-0"
                  data-state={
                    selection.isSelected(entry.id) ? "selected" : undefined
                  }
                >
                  <TableCell className="p-3 align-top">
                    <InlineRowCheckbox
                      selection={selection}
                      id={entry.id}
                      label={`Select entry ${entry.description}`}
                    />
                  </TableCell>
                  <TableCell className="whitespace-nowrap p-3 align-top">
                    {formatFinanceDate(entry.effectiveAt)}
                  </TableCell>
                  <TableCell className="max-w-sm p-3">
                    <p className="break-words">{entry.description}</p>
                    {entry.reversalOfId ? (
                      <p className="text-sm text-muted-foreground">Undo</p>
                    ) : entry.reversedById ? (
                      <p className="text-sm text-muted-foreground">
                        Undone; original kept in history
                      </p>
                    ) : null}
                    {entry.sourceKind === "EXPENSE_BILL" ? (
                      <Button
                        variant="ghost"
                        onClick={() =>
                          void setParams({
                            financeSheet: "bill",
                            billId: entry.sourceId,
                          })
                        }
                      >
                        View expense
                      </Button>
                    ) : null}
                    {[
                      "TRANSFER",
                      "OWNER_CONTRIBUTION",
                      "OWNER_WITHDRAWAL",
                    ].includes(entry.sourceKind) &&
                    !entry.reversalOfId &&
                    !entry.reversedById ? (
                      <Button
                        variant="ghost"
                        aria-label={`Undo ${entry.description}`}
                        onClick={() =>
                          void setParams({
                            financeSheet: "money-reversal",
                            moneyEntryId: entry.id,
                          })
                        }
                      >
                        Undo
                      </Button>
                    ) : null}
                  </TableCell>
                  <TableCell className="p-3 text-right align-top tabular-nums">
                    {money(entry.debitMinor)}
                  </TableCell>
                  <TableCell className="p-3 text-right align-top tabular-nums">
                    {money(entry.creditMinor)}
                  </TableCell>
                  <TableCell className="p-3 text-right align-top tabular-nums">
                    {money(entry.balanceMinor)}
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="p-6 text-center text-muted-foreground"
                >
                  Nothing recorded in these dates.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </section>
      <div className="flex gap-2 empty:hidden">
        {cursors.length > 1 || statement.nextCursor ? (
          <>
            <Button
              variant="outline"
              disabled={cursors.length === 1 || query.isFetching}
              onClick={() => setCursors((value) => value.slice(0, -1))}
            >
              Previous page
            </Button>
            <Button
              variant="outline"
              disabled={
                !statement.nextCursor ||
                snapshot === undefined ||
                query.isFetching
              }
              onClick={() => {
                if (statement.nextCursor)
                  setCursors((value) => [
                    ...value,
                    statement.nextCursor ?? undefined,
                  ])
              }}
            >
              Next page
            </Button>
          </>
        ) : null}
      </div>
    </div>
  )
}
