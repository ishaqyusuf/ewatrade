"use client"

import { parseAsString, parseAsStringEnum, useQueryStates } from "nuqs"
import { BOOKING_FILTERS } from "./preorder-format"

export const PREORDER_SHEETS = [
  "booking",
  "transfer",
  "approve",
  "cancel",
  "refund",
  "remind",
  "review",
  "shipping",
  "progress",
  "close",
  "convert",
] as const
export type PreorderSheet = (typeof PREORDER_SHEETS)[number]

/** `/inventory/shipments/preorders?shipment=<id>&item=<id>`, plus the open sheet. */
export function usePreorderParams() {
  const [params, setParams] = useQueryStates({
    shipment: parseAsString,
    item: parseAsString,
    booking: parseAsString,
    sheet: parseAsStringEnum([...PREORDER_SHEETS]),
    filter: parseAsStringEnum(BOOKING_FILTERS.map((f) => f.id)),
  })
  return { ...params, setParams }
}
