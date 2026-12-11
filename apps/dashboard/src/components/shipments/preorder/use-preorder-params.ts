"use client"

import { parseAsString, useQueryStates } from "nuqs"

/** `preorderLine` opens one shipment line's preorder setup inside the shipment sheet. */
export function usePreorderParams() {
  const [params, setParams] = useQueryStates({ preorderLine: parseAsString })
  return {
    preorderLineId: params.preorderLine,
    setPreorderLine: (lineId: string | null) =>
      setParams({ preorderLine: lineId }),
  }
}

/** The bookings page (owned by Preorder bookings) for one item. */
export function preorderBookingsHref(shipmentId: string, itemId: string) {
  const query = new URLSearchParams({ shipment: shipmentId, item: itemId })
  return `/inventory/shipments/preorders?${query.toString()}`
}
