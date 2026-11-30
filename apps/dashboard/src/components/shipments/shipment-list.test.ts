import { describe, expect, it } from "bun:test"
import {
  type SHIPMENT_FILTERS,
  type ShipmentListRow,
  filterShipments,
  shipmentItemsText,
} from "./shipment-list"

const row = (over: Partial<ShipmentListRow>): ShipmentListRow => ({
  id: "s",
  name: "December feed order",
  reference: "OLM-2211",
  status: "EXPECTED",
  supplierName: "Olam Feeds",
  expectedAt: null,
  lineCount: 3,
  outstandingLineCount: 3,
  ...over,
})

const rows = [
  row({ id: "a" }),
  row({
    id: "b",
    status: "PARTIALLY_RECEIVED",
    name: "Day-old chicks",
    supplierName: "Amo Farm",
    reference: null,
  }),
  row({ id: "c", status: "DRAFT", name: "Broiler finisher" }),
  row({ id: "d", status: "RECEIVED", outstandingLineCount: 0 }),
  row({ id: "e", status: "CLOSED_SHORT", outstandingLineCount: 1 }),
  row({ id: "f", status: "CANCELLED" }),
]

describe("Shipments list", () => {
  it("puts every status in exactly one pill besides All", () => {
    const ids = (filter: (typeof SHIPMENT_FILTERS)[number]["id"]) =>
      filterShipments(rows, filter, null).map((r) => r.id)
    expect(ids("all")).toEqual(["a", "b", "c", "d", "e", "f"])
    expect(ids("on-the-way")).toEqual(["a", "b"])
    expect(ids("draft")).toEqual(["c"])
    expect(ids("done")).toEqual(["d", "e", "f"])
  })

  it("searches name, supplier and reference, ignoring case", () => {
    expect(filterShipments(rows, "all", "amo").map((r) => r.id)).toEqual(["b"])
    expect(
      filterShipments(rows, "on-the-way", "olm-22").map((r) => r.id),
    ).toEqual(["a"])
    expect(filterShipments(rows, "draft", "  ")).toHaveLength(1)
  })

  it("says what is still to come or won't arrive", () => {
    expect(shipmentItemsText(row({ outstandingLineCount: 0 }))).toBe("3 all in")
    expect(shipmentItemsText(row({ outstandingLineCount: 1 }))).toBe(
      "1 of 3 still to come",
    )
    expect(
      shipmentItemsText(
        row({ status: "CLOSED_SHORT", outstandingLineCount: 1 }),
      ),
    ).toBe("1 of 3 won’t arrive")
  })
})
