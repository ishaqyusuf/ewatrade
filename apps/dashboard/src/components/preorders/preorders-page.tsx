"use client"

import {
  type InventoryPageAccess,
  InventoryPageHeader,
} from "@/components/inventory/inventory-header"
import { ScrollableContent } from "@/components/scrollable-content"
import { useTRPC } from "@/trpc/client"
import {
  Badge,
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
} from "@ewatrade/ui"
import {
  Alert02Icon,
  DeliveryTruck01Icon,
  InboxIcon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useQuery } from "@tanstack/react-query"
import Link from "next/link"
import type { ReactNode } from "react"
import {
  BOOKING_FILTERS,
  type BookingFilter,
  type PreorderBooking,
  type PreorderItem,
  type Tone,
  bookingBucket,
  bookingChip,
  dayText,
  itemState,
  naira,
  nextDueOpen,
  primaryAction,
} from "./preorder-format"
import { PreorderSheets } from "./preorder-sheets"
import { STAGES, type Stage, ToneBadge, itemLabel } from "./preorder-ui"
import { usePreorderParams } from "./use-preorder-params"

type StoreSummary = { currencyCode: string; id: string; name: string }

const surface =
  "overflow-hidden rounded-[var(--ui-radius-surface)] border border-border bg-card"

/**
 * Inventory › Shipments › one shipment's preorder bookings (Workshop
 * finance/preorder-bookings 01 "Item tabs"): progress + Convert, an item tab per
 * preorder item with counts, then that item's bookings with money state.
 */
export function PreordersPage({
  store,
  storePicker,
}: Pick<InventoryPageAccess, "storePicker"> & { store: StoreSummary }) {
  const trpc = useTRPC()
  const { shipment: shipmentId, item, filter, setParams } = usePreorderParams()
  const book = useQuery(trpc.finance.book.queryOptions())
  const shipment = useQuery(
    trpc.finance.shipments.detail.queryOptions(
      { bookId: book.data?.id ?? "", shipmentId: shipmentId ?? "" },
      { enabled: Boolean(book.data && shipmentId) },
    ),
  )
  const items = useQuery(
    trpc.preorders.items.queryOptions(
      { shipmentId: shipmentId ?? "" },
      { enabled: Boolean(shipmentId) },
    ),
  )
  const updates = useQuery(
    trpc.preorders.shipmentUpdates.queryOptions(
      { shipmentId: shipmentId ?? "" },
      { enabled: Boolean(shipmentId) },
    ),
  )
  const list = (items.data?.items ?? []).filter((i) => i.status !== "DRAFT")
  const current = list.find((i) => i.id === item) ?? list[0] ?? null
  const bookings = useQuery(
    trpc.preorders.bookings.queryOptions(
      { itemId: current?.id ?? "", limit: 200 },
      { enabled: Boolean(current) },
    ),
  )
  const reviews = useQuery(
    trpc.preorders.reviews.queryOptions(
      { storeId: store.id },
      { enabled: Boolean(shipmentId) },
    ),
  )
  const itemIds = new Set(list.map((i) => i.id))
  const openReviews = (reviews.data?.reviews ?? []).filter(
    (r) => !r.itemId || itemIds.has(r.itemId),
  )
  const stage = (updates.data?.updates[0]?.stage ?? null) as Stage | null
  const estimate = updates.data?.updates.find(
    (u) => u.estimatedArrivalAt,
  )?.estimatedArrivalAt

  const open = (
    sheet: NonNullable<ReturnType<typeof usePreorderParams>["sheet"]>,
    booking?: string,
  ) => void setParams({ sheet, booking: booking ?? null })

  let body: ReactNode
  if (!shipmentId)
    body = (
      <Empty
        title="Pick a shipment"
        text="Open a shipment with preorder items to see its bookings."
        action={
          <Button render={<Link href="/inventory/shipments" />}>
            Open Shipments
          </Button>
        }
      />
    )
  else if (items.isError || shipment.isError)
    body = (
      <Empty
        title="Preorders couldn’t load"
        text={
          (items.error ?? shipment.error)?.message ??
          "Check your connection and try again."
        }
        action={
          <Button
            variant="outline"
            onClick={() => {
              void items.refetch()
              void shipment.refetch()
            }}
          >
            Try again
          </Button>
        }
      />
    )
  else if (!items.isSuccess || !shipment.data)
    body = (
      <output aria-live="polite" className="text-sm text-muted-foreground">
        Loading…
      </output>
    )
  else if (!current)
    body = (
      <Empty
        title="No preorder items yet"
        text="Offer a shipment line for preorder from the shipment record."
        action={
          <Button
            variant="outline"
            render={
              <Link href={`/inventory/shipments?shipment=${shipmentId}`} />
            }
          >
            Open shipment
          </Button>
        }
      />
    )
  else
    body = (
      <>
        <ShipmentHead
          name={shipment.data.name}
          reference={shipment.data.reference}
          stage={stage}
          estimate={estimate ?? null}
          onProgress={() => open("progress")}
          onConvert={() => open("convert")}
        />
        <div
          className="flex gap-1 overflow-x-auto border-b border-border"
          role="tablist"
          aria-label="Preorder items"
        >
          {list.map((i) => (
            <button
              key={i.id}
              type="button"
              role="tab"
              aria-selected={i.id === current.id}
              className={cn(
                "-mb-px flex shrink-0 items-center gap-2 border-b-2 border-transparent px-3 py-2.5 text-sm font-medium text-muted-foreground hover:text-foreground",
                i.id === current.id && "border-foreground text-foreground",
              )}
              onClick={() =>
                void setParams({ item: i.id, filter: null, booking: null })
              }
            >
              {itemLabel(i)}
              <ToneBadge value={itemState(i)} />
            </button>
          ))}
        </div>
        <ItemCard
          item={current}
          onShipping={() => open("shipping")}
          onClose={() => open("close")}
        />
        {current.shippingMode === "LATER" &&
        current.unitShippingMinor == null ? (
          <div className="flex flex-wrap items-center gap-3 rounded-[var(--ui-radius-surface)] border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
            <HugeiconsIcon
              icon={Alert02Icon}
              className="size-4"
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1">
              Shipping isn’t set. {current.counts.liveBookings} bookings get a
              shipping due line once you set it.
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => open("shipping")}
            >
              Set shipping
            </Button>
          </div>
        ) : null}
        <BookingsSection
          item={current}
          bookings={bookings.data?.bookings ?? null}
          error={bookings.isError ? bookings.error.message : null}
          filter={(filter ?? "all") as BookingFilter}
          reviewCount={openReviews.length}
          onFilter={(id) =>
            void setParams({ filter: id === "all" ? null : id })
          }
          onOpen={open}
        />
      </>
    )

  return (
    <ScrollableContent>
      <div className="flex min-w-0 flex-1 flex-col gap-4 pt-4 pb-8">
        <InventoryPageHeader storePicker={storePicker} showShipments />
        {body}
      </div>
      {book.data && current && shipment.data ? (
        <PreorderSheets
          book={book.data}
          store={store}
          shipmentId={shipmentId ?? ""}
          shipmentName={shipment.data.name}
          item={current}
          bookings={bookings.data?.bookings ?? []}
          reviews={openReviews}
          items={list}
          stage={stage}
          estimate={estimate ?? null}
          updates={updates.data?.updates ?? []}
        />
      ) : null}
    </ScrollableContent>
  )
}

function ShipmentHead({
  name,
  reference,
  stage,
  estimate,
  onProgress,
  onConvert,
}: {
  name: string
  reference: string | null | undefined
  stage: Stage | null
  estimate: Date | string | null
  onProgress: () => void
  onConvert: () => void
}) {
  const at = stage ? STAGES.findIndex((s) => s[0] === stage) : -1
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="grid min-w-0 flex-1 gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">
          {reference ? `${reference} · ` : ""}
          {name}
        </h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <ol
            className="flex flex-wrap items-center gap-2"
            aria-label="Progress"
          >
            {STAGES.map(([key, label], index) => (
              <li
                key={key}
                className={cn(
                  "flex items-center gap-1.5",
                  index < at && "text-success-foreground",
                  index === at && "font-semibold text-foreground",
                )}
                aria-current={index === at ? "step" : undefined}
              >
                {index ? (
                  <span className="mr-0.5 h-px w-4 bg-border" aria-hidden />
                ) : null}
                <span
                  className={cn(
                    "size-2 rounded-full border-[1.5px] border-current",
                    index <= at && "bg-current",
                  )}
                  aria-hidden
                />
                {label}
              </li>
            ))}
          </ol>
          {estimate && stage !== "ARRIVED" ? (
            <span>Estimate {dayText(estimate)}</span>
          ) : null}
        </div>
      </div>
      <div className="flex items-center gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
        <Button variant="outline" onClick={onProgress}>
          <HugeiconsIcon
            icon={DeliveryTruck01Icon}
            data-icon="inline-start"
            aria-hidden="true"
          />
          Update progress
        </Button>
        <Button
          variant={stage === "ARRIVED" ? "default" : "outline"}
          onClick={onConvert}
        >
          Convert to orders
        </Button>
      </div>
    </div>
  )
}

function ItemCard({
  item,
  onShipping,
  onClose,
}: {
  item: PreorderItem
  onShipping: () => void
  onClose: () => void
}) {
  const cur = item.currencyCode
  const c = item.counts
  const held = c.heldUnits + c.awaitingApprovalUnits + c.awaitingPaymentUnits
  const verified = c.activeUnits + c.convertedUnits
  const cap = item.maxUnits ?? Math.max(item.minUnits ?? 0, c.placedUnits, 1)
  const pct = (n: number) => `${Math.min(100, (n / cap) * 100)}%`
  const plan =
    item.plan.kind === "FULL"
      ? "Full payment"
      : item.plan.valueMode === "PERCENT"
        ? item.plan.rows
            .map((r, i, all) =>
              i === all.length - 1 ? "balance" : `${r.value ?? ""}%`,
            )
            .join(" + ")
        : `${item.plan.rows.length}-part plan`
  const facts = [
    naira(item.unitPriceMinor, cur),
    `shipping ${item.unitShippingMinor == null ? "not set" : naira(item.unitShippingMinor, cur)}`,
    plan,
    item.paymentMode === "PAY_TO_BOOK" ? "Pay to book" : "Verify then pay",
    `${item.quota.deadlinePassed ? "closed" : "closes"} ${dayText(item.commitDeadline, false)}`,
  ].join(" · ")
  const stats: [string, ReactNode, string?][] = [
    ["Booked", c.placedUnits, "units"],
    ["Held", held, "unpaid"],
    [
      "Verified",
      verified,
      item.minUnits != null ? `of ${item.minUnits} min` : undefined,
    ],
    ["Min / Max", `${item.minUnits ?? "—"} / ${item.maxUnits ?? "—"}`],
    [
      "Places left",
      item.quota.placesLeft == null ? "No limit" : item.quota.placesLeft,
    ],
  ]
  return (
    <section className={surface} aria-label={itemLabel(item)}>
      <div className="grid gap-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid min-w-0 gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold">{itemLabel(item)}</h2>
              <ToneBadge value={itemState(item)} />
            </div>
            <p className="text-sm text-muted-foreground">{facts}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {item.shippingMode === "LATER" &&
            item.unitShippingMinor == null &&
            item.status !== "CANCELLED" ? (
              <Button size="sm" variant="outline" onClick={onShipping}>
                Set shipping
              </Button>
            ) : null}
            {item.status === "OPEN" ? (
              <Button size="sm" variant="outline" onClick={onClose}>
                Close or cancel
              </Button>
            ) : null}
          </div>
        </div>
        {item.minUnits != null || item.maxUnits != null ? (
          <div>
            <div
              className="relative h-2.5 rounded-full bg-muted"
              role="img"
              aria-label={`${verified} verified, ${held} held${item.maxUnits != null ? ` of ${item.maxUnits}` : ""}`}
            >
              <span
                className="absolute inset-y-0 left-0 rounded-full bg-amber-400/60"
                style={{ width: pct(verified + held) }}
              />
              <span
                className="absolute inset-y-0 left-0 rounded-full bg-success-foreground"
                style={{ width: pct(verified) }}
              />
              {item.minUnits != null ? (
                <span
                  className="absolute -inset-y-1 w-0.5 rounded bg-foreground"
                  style={{ left: pct(item.minUnits) }}
                  title="Minimum"
                />
              ) : null}
            </div>
            <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
              <span>
                {verified} verified · {held} held
              </span>
              <span>
                {item.minUnits != null ? `Min ${item.minUnits} · ` : ""}
                {item.maxUnits != null ? `Max ${item.maxUnits}` : "No max"}
              </span>
            </div>
          </div>
        ) : null}
      </div>
      <dl className="grid grid-cols-2 border-t border-border sm:grid-cols-5">
        {stats.map(([label, value, sub], index) => (
          <div
            key={label}
            className={cn(
              "px-4 py-3 max-sm:border-t max-sm:[&:nth-child(-n+2)]:border-t-0 sm:border-l sm:first:border-l-0",
              index % 2 === 1 && "max-sm:border-l",
              index === stats.length - 1 &&
                "max-sm:col-span-2 max-sm:border-l-0",
              "border-border",
            )}
          >
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-xl font-semibold tabular-nums">
              {value}
              {sub ? (
                <span className="ml-1 text-sm font-medium text-muted-foreground">
                  {sub}
                </span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function BookingsSection({
  item,
  bookings,
  error,
  filter,
  reviewCount,
  onFilter,
  onOpen,
}: {
  item: PreorderItem
  bookings: PreorderBooking[] | null
  error: string | null
  filter: BookingFilter
  reviewCount: number
  onFilter: (id: BookingFilter) => void
  onOpen: (
    sheet: NonNullable<ReturnType<typeof usePreorderParams>["sheet"]>,
    booking?: string,
  ) => void
}) {
  const all = bookings ?? []
  const rows =
    filter === "all" ? all : all.filter((b) => bookingBucket(b) === filter)
  let content: ReactNode
  if (error) content = <Empty title="Bookings couldn’t load" text={error} />
  else if (!bookings)
    content = (
      <output aria-live="polite" className="text-sm text-muted-foreground">
        Loading bookings…
      </output>
    )
  else if (!all.length)
    content = (
      <Empty
        title="No bookings yet"
        text={
          item.status === "OPEN"
            ? "Bookings from your storefront show up here."
            : "This item isn’t taking bookings."
        }
      />
    )
  else if (!rows.length)
    content = (
      <Empty
        title="No bookings here"
        text="Pick All to see every booking."
        action={
          <Button variant="outline" onClick={() => onFilter("all")}>
            Show all
          </Button>
        }
      />
    )
  else
    content = (
      <>
        <div className={cn(surface, "max-md:hidden")}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Booking</TableHead>
                <TableHead>Buyer</TableHead>
                <TableHead className="text-right">Units</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Paid</TableHead>
                <TableHead>Next due</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                <TableHead>
                  <span className="sr-only">Action</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((b) => {
                const action = primaryAction(b)
                const balance = BigInt(b.money.balanceMinor)
                return (
                  <TableRow
                    key={b.id}
                    className="cursor-pointer"
                    onClick={() => onOpen("booking", b.id)}
                  >
                    <TableCell className="whitespace-nowrap tabular-nums">
                      <button
                        type="button"
                        className="font-medium hover:underline"
                        onClick={(e) => {
                          e.stopPropagation()
                          onOpen("booking", b.id)
                        }}
                      >
                        {b.reference}
                      </button>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{b.customerName}</div>
                      <div className="text-xs text-muted-foreground">
                        {b.customerPhone}
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {b.quantity}
                    </TableCell>
                    <TableCell>
                      <ToneBadge value={bookingChip(b)} />
                    </TableCell>
                    <TableCell>
                      <PaidCell booking={b} />
                    </TableCell>
                    <TableCell>
                      <NextDue booking={b} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {naira(balance > 0n ? balance : 0n, b.currencyCode)}
                    </TableCell>
                    <TableCell className="text-right">
                      {action ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={(e) => {
                            e.stopPropagation()
                            onOpen(action[0], b.id)
                          }}
                        >
                          {action[1]}
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
        <ul className={cn(surface, "divide-y divide-border md:hidden")}>
          {rows.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                className="grid w-full gap-1 px-4 py-3 text-left active:bg-muted"
                onClick={() => onOpen("booking", b.id)}
              >
                <span className="flex items-center justify-between gap-3">
                  <span className="truncate font-medium">
                    {b.customerName} · {b.quantity}{" "}
                    {b.quantity === 1 ? "unit" : "units"}
                  </span>
                  <ToneBadge value={bookingChip(b)} />
                </span>
                <span className="flex items-center justify-between gap-3 text-sm text-muted-foreground tabular-nums">
                  <span>
                    {naira(b.money.paidMinor, b.currencyCode)} of{" "}
                    {naira(b.money.totalMinor, b.currencyCode)}
                  </span>
                  <NextDue booking={b} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </>
    )
  return (
    <section className="grid gap-3" aria-label="Bookings">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="sr-only">Booking filter</legend>
          {BOOKING_FILTERS.map((f) => {
            const n =
              f.id === "all"
                ? all.length
                : all.filter((b) => bookingBucket(b) === f.id).length
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-sm font-medium",
                  filter === f.id &&
                    "border-primary bg-primary text-primary-foreground",
                )}
                onClick={() => onFilter(f.id)}
              >
                {f.label}
                <span className="opacity-70 tabular-nums">{n}</span>
              </button>
            )
          })}
        </fieldset>
        {reviewCount ? (
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 text-sm font-medium text-amber-800 dark:text-amber-200"
            onClick={() => onOpen("review")}
          >
            <HugeiconsIcon icon={InboxIcon} className="size-4" aria-hidden />
            To review <span className="tabular-nums">{reviewCount}</span>
          </button>
        ) : null}
      </div>
      {content}
    </section>
  )
}

function PaidCell({ booking: b }: { booking: PreorderBooking }) {
  const total = Number(b.money.totalMinor)
  const pct = total
    ? Math.min(100, (Number(b.money.paidMinor) / total) * 100)
    : 0
  return (
    <div className="min-w-32">
      <span className="tabular-nums">
        {naira(b.money.paidMinor, b.currencyCode)}{" "}
        <span className="text-muted-foreground">
          of {naira(b.money.totalMinor, b.currencyCode)}
        </span>
      </span>
      <div className="mt-1.5 h-1 overflow-hidden rounded bg-muted">
        <div
          className="h-full bg-success-foreground"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

function NextDue({ booking: b }: { booking: PreorderBooking }) {
  if (b.status === "AWAITING_APPROVAL")
    return <span className="text-muted-foreground">After approval</span>
  if (!["HELD", "AWAITING_PAYMENT", "ACTIVE"].includes(b.status))
    return <span className="text-muted-foreground">—</span>
  const next = nextDueOpen(b)
  if (!next) return <span className="text-muted-foreground">—</span>
  const amount =
    b.status === "HELD"
      ? BigInt(b.money.atBookingMinor) - BigInt(b.money.paidMinor)
      : next.openMinor
  return (
    <span className="whitespace-nowrap tabular-nums">
      {naira(amount, b.currencyCode)}{" "}
      <span
        className={
          b.money.overdue
            ? "text-red-700 dark:text-red-300"
            : "text-muted-foreground"
        }
      >
        {b.status === "HELD" || !next.dueAt
          ? "now"
          : dayText(next.dueAt, false)}
      </span>
    </span>
  )
}

function Empty({
  title,
  text,
  action,
}: {
  title: string
  text: string
  action?: ReactNode
}) {
  return (
    <div
      className={cn(
        surface,
        "grid justify-items-center gap-2 px-6 py-10 text-center",
      )}
    >
      <p className="font-medium">{title}</p>
      <p className="max-w-md text-sm text-muted-foreground">{text}</p>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  )
}
