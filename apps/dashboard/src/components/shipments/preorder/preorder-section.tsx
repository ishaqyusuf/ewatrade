"use client"

import { useTRPC } from "@/trpc/client"
import { formatDate } from "@ewatrade/utils/dayjs"
import { useQuery } from "@tanstack/react-query"
import { type ShipmentDetail, errorText, lineName } from "../shipment-data"
import { PreorderStatusPill } from "./preorder-setup"
import { preorderBookingsHref } from "./use-preorder-params"

const CLOSED = ["RECEIVED", "CLOSED_SHORT", "CANCELLED"]

/** Shipment record → Preorder: which lines buyers can book, and how far each has got. */
export function PreorderSection({
  detail,
  onOpen,
  onChooseStock,
}: {
  detail: ShipmentDetail
  onOpen: (lineId: string) => void
  onChooseStock: () => void
}) {
  const trpc = useTRPC()
  const items = useQuery(
    trpc.preorders.items.queryOptions({ shipmentId: detail.id }),
  )
  const byLine = new Map(
    (items.data?.items ?? []).map((i) => [i.shipmentLineId, i]),
  )
  const canAdd = !CLOSED.includes(detail.status)
  const lines = detail.lines.filter((l) => canAdd || byLine.has(l.id))
  if (!lines.length) return null

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Preorder</h3>
      {items.isError ? (
        <p className="text-sm text-destructive">{errorText(items.error)}</p>
      ) : null}
      <div className="divide-y divide-border border border-border text-sm">
        {lines.map((line) => {
          const item = byLine.get(line.id)
          if (!item)
            return (
              <div
                key={line.id}
                className="flex items-center justify-between gap-3 px-3 py-2.5"
              >
                <span className="min-w-0">
                  <span className="block truncate">{lineName(line)}</span>
                  <span className="text-xs text-muted-foreground">
                    {line.expectedQuantity} expected ·{" "}
                    {line.stockItem
                      ? "not offered"
                      : "choose its stock item first"}
                  </span>
                </span>
                {line.stockItem && items.isSuccess ? (
                  <button
                    type="button"
                    className="shrink-0 text-primary"
                    onClick={() => onOpen(line.id)}
                  >
                    Offer for preorder
                  </button>
                ) : !line.stockItem && detail.status === "DRAFT" ? (
                  <button
                    type="button"
                    className="shrink-0 text-primary"
                    onClick={onChooseStock}
                  >
                    Choose stock item
                  </button>
                ) : null}
              </div>
            )
          const q = item.quota
          const limit = q.maxUnits ?? q.minUnits
          const counted = q.maxUnits ? q.placedUnits : q.confirmedUnits
          return (
            <div
              key={line.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-3 py-2.5 sm:grid-cols-[minmax(0,2fr)_auto_minmax(0,1.3fr)_auto_auto]"
            >
              <button
                type="button"
                className="min-w-0 text-left"
                onClick={() => onOpen(line.id)}
              >
                <span className="block truncate font-medium">
                  {item.itemName ?? lineName(line)}
                </span>
                <span className="text-xs text-muted-foreground">
                  Book by {formatDate(item.commitDeadline)} ·{" "}
                  {item.shippingMode === "LATER"
                    ? "shipping later"
                    : "shipping fixed"}
                </span>
              </button>
              <PreorderStatusPill status={item.status} />
              <div className="col-span-2 flex flex-col gap-1 text-xs sm:col-span-1">
                <span className="tabular-nums">
                  {limit
                    ? `${counted} of ${limit}${q.maxUnits ? "" : " to start"}`
                    : `${q.placedUnits} booked · no limit`}
                </span>
                {limit ? (
                  <span className="h-1 bg-muted">
                    <span
                      className="block h-full bg-primary"
                      style={{
                        width: `${Math.min(100, (counted / limit) * 100)}%`,
                      }}
                    />
                  </span>
                ) : null}
              </div>
              <a
                className="text-primary"
                href={preorderBookingsHref(detail.id, item.id)}
              >
                Bookings
              </a>
              <button
                type="button"
                className="text-primary"
                onClick={() => onOpen(line.id)}
              >
                Set up
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}
