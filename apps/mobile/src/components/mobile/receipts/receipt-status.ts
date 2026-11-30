import type { StatusPillTone } from "@/components/mobile/green-till/kit"

/** Paid / Part paid / Unpaid pill shown beside the total in the receipt header. */
export function receiptPaymentStatus(summary: {
  balanceMinor: number
  receivedMinor: number
}): { label: string; tone: StatusPillTone } {
  if (summary.balanceMinor <= 0) return { label: "Paid", tone: "ok" }
  if (summary.receivedMinor > 0) return { label: "Part paid", tone: "warn" }
  return { label: "Unpaid", tone: "warn" }
}
