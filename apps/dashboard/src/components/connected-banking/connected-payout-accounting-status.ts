import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"

type Payout = RouterOutputs["connectedBanking"]["payout"]["get"]

export function connectedPayoutAccountingStatus({
  status,
  finance,
}: Pick<Payout, "status" | "finance">) {
  if (status === "SUCCEEDED_UNPOSTED") {
    if (!finance.principalJournalId) return "Finance posting pending"
    if (finance.feeNeedsReview) return "Provider fee needs Finance review"
    return "Finance posting recorded"
  }
  if (status === "REVERSED_UNPOSTED") {
    if (!finance.principalReturnJournalId || finance.principalReturnNeedsReview)
      return "Finance correction pending"
    if (finance.feeNeedsReview) return "Provider fee needs Finance review"
    return "Finance correction recorded"
  }
  return null
}
