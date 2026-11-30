"use client"

import {
  type InventoryPageAccess,
  InventoryPageHeader,
} from "@/components/inventory/inventory-header"
import {
  InventoryLedgerFilters,
  InventoryLedgerSearch,
} from "@/components/inventory/inventory-ledger-filters"
import { ScrollableContent } from "@/components/scrollable-content"
import { useInventoryLedgerParams } from "@/hooks/use-inventory-ledger-params"
import { useShipmentParams } from "@/hooks/use-shipment-params"
import { useTRPC } from "@/trpc/client"
import {
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@ewatrade/ui"
import { formatDate } from "@ewatrade/utils/dayjs"
import { DeliveryTruck01Icon, PlusSignIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useQuery } from "@tanstack/react-query"
import Link from "next/link"
import type { ReactNode } from "react"
import {
  SHIPMENT_FILTERS,
  type ShipmentFilterId,
  type ShipmentListRow,
  filterShipments,
  shipmentItemsText,
} from "./shipment-list"
import { ShipmentSheet } from "./shipment-sheet"
import { ShipmentStatusBadge } from "./shipment-status"

type StoreSummary = { currencyCode: string; id: string; name: string }

const surface =
  "overflow-hidden rounded-[var(--ui-radius-surface)] border border-border bg-card"

/**
 * Inventory › Shipments: the same header as Stock, History and Transfers
 * (tabs, search, New shipment, status pills), a table on wide screens and
 * two-line rows on phones. Rows open the shipment record sheet.
 */
export function ShipmentsPage({
  store,
  storePicker,
}: Pick<InventoryPageAccess, "storePicker"> & { store: StoreSummary }) {
  const trpc = useTRPC()
  const { setParams } = useShipmentParams()
  const { params, setParams: setFilters } = useInventoryLedgerParams()
  const book = useQuery(trpc.finance.book.queryOptions())
  const list = useQuery(
    trpc.finance.shipments.list.queryOptions(
      { bookId: book.data?.id ?? "", limit: 50 },
      { enabled: Boolean(book.data) },
    ),
  )
  const storeRows = (list.data?.items ?? []).filter(
    (row) => row.storeId === store.id,
  )
  const filter = (
    SHIPMENT_FILTERS.some((item) => item.id === params.filter)
      ? params.filter
      : "all"
  ) as ShipmentFilterId
  const rows = filterShipments(storeRows, filter, params.q)
  const noBook = book.isSuccess && !book.data
  const loaded = list.isSuccess
  const open = (id: string) =>
    void setParams({ shipment: id, shipmentStep: null })
  const startNew = () =>
    void setParams({ shipment: "new", shipmentStep: "edit" })

  let body: ReactNode
  if (noBook)
    body = (
      <ShipmentsEmpty
        title="Set up Finance first"
        text="Shipments record the supplier bill when goods arrive, so they need your Finance book."
        action={<Button render={<Link href="/finance" />}>Open Finance</Button>}
      />
    )
  else if (list.isError || book.isError)
    body = (
      <ShipmentsEmpty
        title="Shipments couldn’t load"
        text="Check your connection and try again."
        action={
          <Button
            variant="outline"
            onClick={() => {
              void book.refetch()
              void list.refetch()
            }}
          >
            Try again
          </Button>
        }
      />
    )
  else if (!loaded) body = <ShipmentsLoading />
  else if (!storeRows.length)
    body = (
      <ShipmentsEmpty
        icon
        title="No shipments yet"
        text="Add one when you order goods from a supplier. Stock goes up when you record what arrived."
        action={
          <Button onClick={startNew}>
            <HugeiconsIcon
              icon={PlusSignIcon}
              data-icon="inline-start"
              aria-hidden="true"
            />
            New shipment
          </Button>
        }
      />
    )
  else if (!rows.length)
    body = (
      <ShipmentsEmpty
        title="No shipments match"
        text="Clear the search or pick All."
        action={
          <Button
            variant="outline"
            onClick={() => void setFilters({ q: null, filter: null })}
          >
            Clear filters
          </Button>
        }
      />
    )
  else body = <ShipmentRows rows={rows} onOpen={open} />

  return (
    <ScrollableContent>
      <div className="flex min-w-0 flex-1 flex-col gap-4 pt-4 pb-8">
        <InventoryPageHeader
          storePicker={storePicker}
          showShipments
          search={
            <InventoryLedgerSearch placeholder="Search shipment, supplier or reference" />
          }
          actions={
            <Button
              className="max-sm:w-full"
              disabled={!book.data}
              onClick={startNew}
            >
              <HugeiconsIcon
                icon={PlusSignIcon}
                data-icon="inline-start"
                aria-hidden="true"
              />
              New shipment
            </Button>
          }
        >
          {loaded && storeRows.length ? (
            <InventoryLedgerFilters
              label="Shipment status"
              filters={SHIPMENT_FILTERS.map((item) => ({
                id: item.id,
                label: `${item.label} ${filterShipments(storeRows, item.id, null).length}`,
              }))}
            />
          ) : null}
        </InventoryPageHeader>
        {body}
      </div>
      {book.data ? <ShipmentSheet book={book.data} store={store} /> : null}
    </ScrollableContent>
  )
}

function ShipmentRows({
  rows,
  onOpen,
}: {
  rows: ShipmentListRow[]
  onOpen: (id: string) => void
}) {
  return (
    <>
      <div className={`${surface} max-md:hidden`}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Shipment</TableHead>
              <TableHead>Supplier</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Items</TableHead>
              <TableHead>Expected</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow
                key={row.id}
                className="cursor-pointer"
                onClick={() => onOpen(row.id)}
              >
                <TableCell>
                  <button
                    type="button"
                    className="text-left font-medium"
                    onClick={(event) => {
                      event.stopPropagation()
                      onOpen(row.id)
                    }}
                  >
                    {row.name}
                  </button>
                  {row.reference ? (
                    <span className="block text-sm text-muted-foreground">
                      {row.reference}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell>{row.supplierName}</TableCell>
                <TableCell>
                  <ShipmentStatusBadge status={row.status} />
                </TableCell>
                <TableCell>{shipmentItemsText(row)}</TableCell>
                <TableCell>
                  {row.expectedAt ? formatDate(row.expectedAt) : "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className={`${surface} divide-y divide-border md:hidden`}>
        {rows.map((row) => (
          <li key={row.id}>
            <button
              type="button"
              onClick={() => onOpen(row.id)}
              className="flex min-h-[72px] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--hover)] active:bg-[var(--hover)]"
            >
              <span className="grid min-w-0 flex-1">
                <span className="truncate font-medium">{row.name}</span>
                <span className="truncate text-sm text-muted-foreground">
                  {row.supplierName}
                  {row.expectedAt ? ` · ${formatDate(row.expectedAt)}` : ""}
                </span>
              </span>
              <span className="grid shrink-0 justify-items-end gap-1">
                <ShipmentStatusBadge status={row.status} />
                <span className="text-sm text-muted-foreground">
                  {shipmentItemsText(row)}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

function ShipmentsEmpty({
  icon,
  title,
  text,
  action,
}: {
  icon?: boolean
  title: string
  text: string
  action: ReactNode
}) {
  return (
    <div
      className={`${surface} grid justify-items-center gap-3 px-6 py-16 text-center`}
      role={title.includes("couldn’t") ? "alert" : undefined}
    >
      {icon ? (
        <span className="grid size-12 place-items-center rounded-xl bg-muted text-muted-foreground">
          <HugeiconsIcon
            icon={DeliveryTruck01Icon}
            className="size-6"
            aria-hidden="true"
          />
        </span>
      ) : null}
      <h2 className="text-lg font-medium">{title}</h2>
      <p className="max-w-sm text-muted-foreground">{text}</p>
      {action}
    </div>
  )
}

function ShipmentsLoading() {
  return (
    <div className={surface} aria-busy="true" aria-label="Loading shipments">
      {[0, 1, 2].map((key) => (
        <div
          key={key}
          className="flex min-h-[72px] items-center gap-3 border-border px-4 not-first:border-t"
        >
          <span className="grid flex-1 gap-2">
            <span className="h-4 w-48 max-w-full animate-pulse rounded bg-muted" />
            <span className="h-3 w-32 animate-pulse rounded bg-muted" />
          </span>
          <span className="h-7 w-24 animate-pulse rounded-full bg-muted" />
        </div>
      ))}
    </div>
  )
}
