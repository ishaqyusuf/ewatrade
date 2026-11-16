export const payoutFinanceSummarySelect = {
  principalJournalId: true,
  feeJournalId: true,
  feeMinor: true,
  corrections: {
    select: { kind: true, journalId: true, combinedFeeRefundJournalId: true },
  },
} as const

type Posting = {
  principalJournalId: string
  feeJournalId: string | null
  feeMinor: bigint | null
  corrections: Array<{
    kind: "PRINCIPAL_RETURN" | "FEE_REFUND"
    journalId: string
    combinedFeeRefundJournalId: string | null
  }>
}

export function payoutFinanceSummary(row: {
  status: string
  financeConfirmedFeeMinor: bigint | null
  financePosting: Posting | null
}) {
  const posting = row.financePosting
  const principalReturn = posting?.corrections.find(
    (entry) => entry.kind === "PRINCIPAL_RETURN",
  )
  const feeRefund = posting?.corrections.find(
    (entry) => entry.kind === "FEE_REFUND",
  )
  const feeRefundJournalId =
    feeRefund?.journalId ?? principalReturn?.combinedFeeRefundJournalId ?? null
  return {
    principalJournalId: posting?.principalJournalId ?? null,
    feeJournalId: posting?.feeJournalId ?? null,
    principalReturnJournalId: principalReturn?.journalId ?? null,
    feeRefundJournalId,
    feeNeedsReview: Boolean(
      posting &&
        ((posting.feeMinor === null && row.financeConfirmedFeeMinor !== 0n) ||
          (row.status === "REVERSED_UNPOSTED" &&
            posting.feeJournalId &&
            !feeRefundJournalId)),
    ),
    principalReturnNeedsReview: Boolean(
      posting && row.status === "REVERSED_UNPOSTED" && !principalReturn,
    ),
  }
}
