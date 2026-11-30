import { compareExactDecimals } from "@ewatrade/utils/exact-decimal"

type LineQuantities = {
  expectedQuantity: string
  receivedQuantity: string
  outstandingQuantity: string
}

/** Item row text on a shipment. Once a shipment is cancelled or closed short,
 * nothing more is coming, so the remainder reads "won't arrive". */
export function shipmentLineProgress(line: LineQuantities, ended: boolean) {
  const left = compareExactDecimals(line.outstandingQuantity, "0") > 0
  if (line.receivedQuantity === "0")
    return ended
      ? `${line.expectedQuantity} won’t arrive`
      : `${line.expectedQuantity} expected`
  const arrived = `${line.receivedQuantity} of ${line.expectedQuantity} in`
  if (!left) return arrived
  return `${arrived} · ${line.outstandingQuantity} ${ended ? "won’t arrive" : "to come"}`
}
