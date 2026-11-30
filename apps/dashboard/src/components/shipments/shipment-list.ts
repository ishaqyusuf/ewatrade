import type { ShipmentStatus } from "@ewatrade/utils/shipments"

/** The list fields the Shipments page reads (`finance.shipments.list`). */
export type ShipmentListRow = {
  id: string
  name: string
  reference: string | null
  status: ShipmentStatus
  supplierName: string
  expectedAt: Date | string | null
  lineCount: number
  outstandingLineCount: number
}

const ON_THE_WAY: ShipmentStatus[] = ["EXPECTED", "PARTIALLY_RECEIVED"]
const DONE: ShipmentStatus[] = ["RECEIVED", "CLOSED_SHORT", "CANCELLED"]

/** Status pills on the Shipments page, in order. */
export const SHIPMENT_FILTERS = [
  { id: "all", label: "All" },
  { id: "on-the-way", label: "On the way" },
  { id: "draft", label: "Drafts" },
  { id: "done", label: "Done" },
] as const

export type ShipmentFilterId = (typeof SHIPMENT_FILTERS)[number]["id"]

function inFilter(status: ShipmentStatus, filter: ShipmentFilterId) {
  if (filter === "on-the-way") return ON_THE_WAY.includes(status)
  if (filter === "draft") return status === "DRAFT"
  if (filter === "done") return DONE.includes(status)
  return true
}

/** Rows in a status pill whose name, supplier or reference contain `query`. */
export function filterShipments<Row extends ShipmentListRow>(
  rows: Row[],
  filter: ShipmentFilterId,
  query: string | null | undefined,
): Row[] {
  const q = query?.trim().toLowerCase()
  return rows.filter(
    (row) =>
      inFilter(row.status, filter) &&
      (!q ||
        [row.name, row.supplierName, row.reference ?? ""].some((text) =>
          text.toLowerCase().includes(q),
        )),
  )
}

/** "3 all in", "1 of 2 still to come" or, once closed, "1 of 3 won’t arrive". */
export function shipmentItemsText(row: ShipmentListRow) {
  if (!row.outstandingLineCount) return `${row.lineCount} all in`
  if (row.status === "CANCELLED" || row.status === "CLOSED_SHORT")
    return `${row.outstandingLineCount} of ${row.lineCount} won’t arrive`
  return `${row.outstandingLineCount} of ${row.lineCount} still to come`
}
