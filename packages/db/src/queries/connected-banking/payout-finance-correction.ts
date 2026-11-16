import type { Prisma, PrismaClient } from "../../../generated/prisma/client"
import { lockFinanceBook } from "../finance/access"
import { reverseFinanceBillPaymentInTransaction } from "../finance/bill-corrections"
import { financePostingCommandId } from "../finance/commands"
import { reverseFinanceMoneyInTransaction } from "../finance/money-reversals"
import { postFinanceJournalInTransaction } from "../finance/posting"
import { financePayloadHash } from "../finance/rules"
import { runInOwnTransaction } from "../own-transaction"
import {
  CONNECTED_BANKING_FINANCE_ROLES,
  type ConnectedBankingActor,
  lockConnectedBankingActor,
} from "./access"
import { connectedBankingRefusal } from "./errors"
import {
  assertConnectedFinanceAccess,
  connectedFinanceEnvironmentMatches,
} from "./finance-source-link"
import { reverseSupplierPayout } from "./finance-supplier-payout"
import { bankStatementObservationFingerprint } from "./statement-activity"

type ConnectedPayoutFinanceCorrectionKind = "PRINCIPAL_RETURN" | "FEE_REFUND"

const payoutSelect = {
  id: true,
  provider: true,
  environment: true,
  providerReference: true,
  providerTransferRef: true,
  sourceFingerprint: true,
  status: true,
  submissionClaimedAt: true,
  settledAt: true,
  reversedAt: true,
  needsReview: true,
  currencyCode: true,
  amountMinor: true,
  approvedByUserId: true,
  financeConfirmedFeeMinor: true,
  financeConfirmedFeeAt: true,
} as const satisfies Prisma.ConnectedBankPayoutSelect

const correctionSelect = {
  id: true,
  kind: true,
  statementEntryId: true,
  journalId: true,
  combinedFeeRefundJournalId: true,
  combinedFeeRefundMinor: true,
  amountMinor: true,
  effectiveAt: true,
  reviewedDigest: true,
  reason: true,
} as const satisfies Prisma.ConnectedPayoutFinanceCorrectionSelect

function blocked(message: string) {
  return { status: "BLOCKED" as const, message }
}

type Correction = Prisma.ConnectedPayoutFinanceCorrectionGetPayload<{
  select: typeof correctionSelect
}>
function corrected(
  row: Correction,
  currencyCode: string,
  component?: { journalId: string; amountMinor: bigint },
) {
  return {
    status: "CORRECTED" as const,
    correctionId: row.id,
    kind: component ? ("FEE_REFUND" as const) : row.kind,
    statementEntryId: row.statementEntryId,
    journalId: component?.journalId ?? row.journalId,
    amountMinor: (component?.amountMinor ?? row.amountMinor).toString(),
    currencyCode,
    effectiveAt: row.effectiveAt,
    reviewedDigest: row.reviewedDigest,
    reason: row.reason,
  }
}

async function lockPayoutReturn(
  tx: Prisma.TransactionClient,
  actor: ConnectedBankingActor,
  payoutId: string,
) {
  assertConnectedFinanceAccess(actor)
  await lockConnectedBankingActor(tx, actor, CONNECTED_BANKING_FINANCE_ROLES)
  const tenant = await tx.tenant.findFirst({
    where: { id: actor.tenantId, dataClassification: "LIVE" },
    select: { id: true },
  })
  if (!tenant) throw connectedBankingRefusal.financeOnly()

  const scope = { tenantId: tenant.id, payoutId }
  const before = await tx.connectedPayoutFinancePosting.findFirst({
    where: scope,
    select: { bookId: true },
  })
  const payoutQuery = {
    where: { id: payoutId, tenantId: tenant.id },
    select: payoutSelect,
  }
  if (!before) {
    if (!(await tx.connectedBankPayout.findFirst(payoutQuery)))
      throw connectedBankingRefusal.notFound()
    return blocked(
      "This payout needs an original Finance posting before it can be corrected.",
    )
  }

  // Match the linked posting command's authority, Book and payout lock order.
  const book = await lockFinanceBook(tx, { ...actor, bookId: before.bookId })
  await tx.$queryRaw`
    SELECT "id" FROM "ConnectedBankPayout"
    WHERE "id"=${payoutId} AND "tenantId"=${tenant.id} FOR UPDATE`
  const [payout, posting] = await Promise.all([
    tx.connectedBankPayout.findFirst(payoutQuery),
    tx.connectedPayoutFinancePosting.findFirst({ where: scope }),
  ])
  if (!payout) throw connectedBankingRefusal.notFound()
  if (!connectedFinanceEnvironmentMatches(payout.environment))
    return blocked("The payout belongs to another provider environment.")

  if (
    payout.status !== "REVERSED_UNPOSTED" ||
    payout.approvedByUserId !== actor.actorUserId ||
    !payout.reversedAt ||
    !payout.submissionClaimedAt ||
    !payout.settledAt
  )
    return blocked("The provider has not confirmed a reversal for this payout.")
  if (
    !posting ||
    posting.bookId !== book.id ||
    book.currencyCode !== payout.currencyCode ||
    posting.amountMinor !== payout.amountMinor
  )
    return blocked("The original Finance posting does not match this payout.")

  return { status: "OPEN" as const, tenantId: tenant.id, payout, posting, book }
}

type LockedReturn = Extract<
  Awaited<ReturnType<typeof lockPayoutReturn>>,
  { status: "OPEN" }
>

async function reviewOriginalComponent(
  tx: Prisma.TransactionClient,
  { book, posting, payout }: LockedReturn,
  kind: ConnectedPayoutFinanceCorrectionKind,
) {
  const principal = kind === "PRINCIPAL_RETURN"
  const journalId = principal
    ? posting.principalJournalId
    : posting.feeJournalId
  const originalAccountId = principal
    ? posting.principalAccountId
    : posting.feeAccountId
  const amount = principal ? posting.amountMinor : posting.feeMinor
  if (!journalId || !originalAccountId || amount === null || amount <= 0n)
    return blocked(
      "There is no original Finance posting for this payout component.",
    )
  const original = await tx.financeJournalEntry.findFirst({
    where: {
      id: journalId,
      bookId: book.id,
      sourceKind: principal
        ? {
            in: [
              "TRANSFER",
              "OWNER_WITHDRAWAL",
              "BILL_PAYMENT",
              "PURCHASE_PAYMENT",
              "SUPPLIER_ADVANCE",
              "SUPPLIER_OPENING_PAYMENT",
            ],
          }
        : "connected_bank_payout_fee",
      ...(principal ? {} : { sourceId: payout.id }),
      reversalOfId: null,
    },
    select: {
      sourceKind: true,
      sourceId: true,
      effectiveAt: true,
      reversal: { select: { id: true } },
      lines: {
        select: { accountId: true, debitMinor: true, creditMinor: true },
        take: 3,
      },
    },
  })
  if (
    !original ||
    ((original.sourceKind === "TRANSFER" ||
      original.sourceKind === "OWNER_WITHDRAWAL") &&
      original.sourceId !== `connected-payout:${payout.id}`) ||
    original.reversal ||
    original.lines.length !== 2 ||
    !original.lines.some(
      (line) =>
        line.accountId === originalAccountId &&
        line.debitMinor === amount &&
        line.creditMinor === 0n,
    ) ||
    !original.lines.some(
      (line) =>
        line.accountId === posting.bankAccountId &&
        line.creditMinor === amount &&
        line.debitMinor === 0n,
    )
  )
    return blocked(
      "The original Finance posting changed or already has a correction.",
    )

  return {
    status: "AVAILABLE" as const,
    kind,
    amount,
    originalJournalId: journalId,
    originalSourceId: original.sourceId,
    originalSourceKind: original.sourceKind,
    originalEffectiveAt: original.effectiveAt,
    originalAccountId,
  }
}

type OriginalComponent = Extract<
  Awaited<ReturnType<typeof reviewOriginalComponent>>,
  { status: "AVAILABLE" }
>

async function lockReturnCredit(
  tx: Prisma.TransactionClient,
  { book, payout, tenantId }: LockedReturn,
  from: Date,
  amounts: bigint[],
  combinedAmount?: bigint,
) {
  const references = [
    payout.providerReference,
    payout.providerTransferRef,
  ].filter((value): value is string => Boolean(value))
  const evidenceReferences = references.map((value) =>
    bankStatementObservationFingerprint(payout, "reference", value),
  )
  const now = new Date()
  const where = {
    tenantId,
    sourceFingerprint: payout.sourceFingerprint,
    providerReferenceFingerprint: { in: evidenceReferences },
    direction: "CREDIT",
    currencyCode: payout.currencyCode,
    amountMinor: { in: amounts },
    occurredAt: { gte: from, lte: now },
  } satisfies Prisma.BankStatementEntryWhereInput
  const candidates = () =>
    tx.bankStatementEntry.findMany({
      where,
      orderBy: [{ amountMinor: "desc" }, { id: "asc" }],
      select: { id: true, amountMinor: true },
      take: 2,
    })
  const evidenceRows = await candidates()
  const first = evidenceRows[0]
  if (combinedAmount !== undefined && first?.amountMinor !== combinedAmount)
    return { status: "NO_COMBINED_CREDIT" as const }
  if (evidenceRows.length !== 1 || !first)
    return blocked(
      combinedAmount === undefined
        ? "Sync one matching statement credit to confirm the returned amount."
        : "The statement contains more than one possible credit for this combined return.",
    )

  // A concurrent statement sync can flag changed evidence. Read it again
  // after locking so no flagged or replaced proof can reach the journal.
  await tx.$queryRaw`
    SELECT "id" FROM "BankStatementEntry"
    WHERE "id"=${first.id} AND "tenantId"=${tenantId} FOR UPDATE`
  const lockedCandidates = await candidates()
  if (lockedCandidates.length !== 1 || lockedCandidates[0]?.id !== first.id)
    return blocked("The statement credits changed during reconciliation.")
  const evidence = await tx.bankStatementEntry.findFirst({
    where: {
      ...where,
      id: first.id,
      identityStrength: "STABLE",
      evidenceConflictAt: null,
    },
    select: {
      id: true,
      amountMinor: true,
      occurredAt: true,
      providerTransactionFingerprint: true,
      providerReferenceFingerprint: true,
    },
  })
  if (!evidence)
    return blocked(
      "The matching statement credit does not have stable evidence.",
    )
  const matchedReference =
    references[
      evidenceReferences.findIndex(
        (fingerprint) => fingerprint === evidence.providerReferenceFingerprint,
      )
    ]
  if (
    !matchedReference ||
    (await tx.connectedBankPayout.findFirst({
      where: {
        tenantId,
        sourceFingerprint: payout.sourceFingerprint,
        id: { not: payout.id },
        OR: [
          { providerReference: matchedReference },
          { providerTransferRef: matchedReference },
        ],
      },
      select: { id: true },
    }))
  )
    return blocked("This statement credit has an ambiguous payout reference.")
  if (
    await tx.connectedPayoutFinanceCorrection.findUnique({
      where: { statementEntryId: evidence.id },
      select: { id: true },
    })
  )
    return blocked(
      "This statement credit was already used for a payout correction.",
    )
  if (
    evidence.occurredAt < book.startsAt ||
    (book.closedThrough && evidence.occurredAt <= book.closedThrough)
  )
    return blocked(
      "The statement credit falls outside the open Finance period.",
    )

  return { status: "AVAILABLE" as const, evidence }
}

type CreditEvidence = Extract<
  Awaited<ReturnType<typeof lockReturnCredit>>,
  { status: "AVAILABLE" }
>["evidence"]

function reviewComponent(
  { payout, posting }: LockedReturn,
  original: OriginalComponent,
  evidence: CreditEvidence,
  fee?: OriginalComponent,
) {
  const reviewedDigest = financePayloadHash({
    payoutId: payout.id,
    postingId: posting.id,
    kind: original.kind,
    originalJournalId: original.originalJournalId,
    sourceFingerprint: payout.sourceFingerprint,
    amount: original.amount,
    currencyCode: payout.currencyCode,
    evidence,
    ...(fee
      ? {
          combinedFee: {
            originalJournalId: fee.originalJournalId,
            amount: fee.amount,
          },
        }
      : {}),
  })
  return {
    status: "AVAILABLE" as const,
    kind: original.kind,
    statementEntryId: evidence.id,
    effectiveAt: evidence.occurredAt,
    reviewedDigest,
    amountMinor: original.amount.toString(),
    currencyCode: payout.currencyCode,
    originalJournalId: original.originalJournalId,
    originalSourceId: original.originalSourceId,
    originalSourceKind: original.originalSourceKind,
    posting,
    originalAccountId: original.originalAccountId,
  }
}

type AvailableCorrection = ReturnType<typeof reviewComponent>

async function appendReversalJournal(
  tx: Prisma.TransactionClient,
  actor: ConnectedBankingActor,
  review: AvailableCorrection,
  reason: string,
) {
  const { posting } = review
  const principal = review.kind === "PRINCIPAL_RETURN"
  const sourceKind = principal
    ? "connected_bank_payout_correction"
    : "connected_bank_payout_fee_correction"
  const correction = {
    ...actor,
    bookId: posting.bookId,
    clientCommandId: financePostingCommandId(posting.id, sourceKind),
    effectiveAt: review.effectiveAt,
  }
  if (!principal) {
    await postFinanceJournalInTransaction(tx, {
      ...correction,
      sourceId: posting.payoutId,
      sourceKind,
      reversalOfId: review.originalJournalId,
      description: `Connected payout fee refunded: ${reason}`,
      lines: [
        {
          accountId: posting.bankAccountId,
          side: "DEBIT",
          amountMinor: review.amountMinor,
        },
        {
          accountId: review.originalAccountId,
          side: "CREDIT",
          amountMinor: review.amountMinor,
        },
      ],
    })
  } else if (review.originalSourceKind === "BILL_PAYMENT") {
    await reverseFinanceBillPaymentInTransaction(
      tx,
      { ...correction, paymentId: review.originalSourceId, reason },
      { connectedPayoutId: posting.payoutId },
    )
  } else if (
    review.originalSourceKind === "PURCHASE_PAYMENT" ||
    review.originalSourceKind === "SUPPLIER_ADVANCE" ||
    review.originalSourceKind === "SUPPLIER_OPENING_PAYMENT"
  ) {
    await reverseSupplierPayout(tx, {
      ...correction,
      originalJournalId: review.originalJournalId,
      originalSourceId: review.originalSourceId,
      sourceKind: review.originalSourceKind,
      postingId: posting.id,
      reason,
    })
  } else {
    await reverseFinanceMoneyInTransaction(
      tx,
      { ...correction, entryId: review.originalJournalId, reason },
      { connectedPayoutPostingId: posting.id },
    )
  }
  return tx.financeJournalEntry.findUniqueOrThrow({
    where: { reversalOfId: review.originalJournalId },
    select: { id: true },
  })
}

async function applyCorrection(
  tx: Prisma.TransactionClient,
  actor: ConnectedBankingActor,
  review: AvailableCorrection,
  combinedFee?: AvailableCorrection,
) {
  const reason = combinedFee
    ? "Verified principal and fee return in one bank statement credit."
    : "Verified return on the connected bank statement."
  const journal = await appendReversalJournal(tx, actor, review, reason)
  const feeJournal = combinedFee
    ? await appendReversalJournal(tx, actor, combinedFee, reason)
    : null
  return tx.connectedPayoutFinanceCorrection.create({
    data: {
      tenantId: actor.tenantId,
      postingId: review.posting.id,
      bookId: review.posting.bookId,
      kind: review.kind,
      statementEntryId: review.statementEntryId,
      journalId: journal.id,
      ...(combinedFee && feeJournal
        ? {
            combinedFeeRefundJournalId: feeJournal.id,
            combinedFeeRefundMinor: BigInt(combinedFee.amountMinor),
          }
        : {}),
      amountMinor: BigInt(review.amountMinor),
      effectiveAt: review.effectiveAt,
      reviewedDigest: review.reviewedDigest,
      reason,
      actorUserId: actor.actorUserId,
    },
    select: correctionSelect,
  })
}

function combinedFeeOutcome(row: Correction, currencyCode: string) {
  if (!row.combinedFeeRefundJournalId || row.combinedFeeRefundMinor === null)
    return null
  return corrected(row, currencyCode, {
    journalId: row.combinedFeeRefundJournalId,
    amountMinor: row.combinedFeeRefundMinor,
  })
}

async function readSavedCorrections(
  tx: Prisma.TransactionClient,
  { tenantId, posting }: LockedReturn,
) {
  return tx.connectedPayoutFinanceCorrection.findMany({
    where: { tenantId, postingId: posting.id },
    select: correctionSelect,
  })
}

async function postSeparateCorrection(
  tx: Prisma.TransactionClient,
  actor: ConnectedBankingActor,
  context: LockedReturn,
  kind: ConnectedPayoutFinanceCorrectionKind,
) {
  if (context.posting.amountMinor === context.posting.feeMinor)
    return blocked(
      "The statement cannot distinguish the principal credit from an equal fee credit.",
    )
  const original = await reviewOriginalComponent(tx, context, kind)
  if (original.status !== "AVAILABLE") return original
  const credit = await lockReturnCredit(
    tx,
    context,
    original.originalEffectiveAt,
    [original.amount],
  )
  if (credit.status === "BLOCKED") return credit
  if (credit.status !== "AVAILABLE")
    return blocked(
      "Sync one matching statement credit to confirm the returned amount.",
    )
  const review = reviewComponent(context, original, credit.evidence)
  const saved = await applyCorrection(tx, actor, review)
  return corrected(saved, review.currencyCode)
}

/** A single booked credit pays both reversals only when it is the exact
 * principal plus an independently confirmed, already booked fee. */
async function postCombinedCorrection(
  tx: Prisma.TransactionClient,
  actor: ConnectedBankingActor,
  context: LockedReturn,
  previous: Correction[],
) {
  const { payout, posting } = context
  const feeMinor = posting.feeMinor
  const combinedFee = previous.find(
    (row) => row.combinedFeeRefundJournalId !== null,
  )
  if (combinedFee)
    return {
      principal: corrected(combinedFee, payout.currencyCode),
      fee: combinedFeeOutcome(combinedFee, payout.currencyCode),
    }
  if (
    feeMinor === null ||
    feeMinor <= 0n ||
    !posting.feeJournalId ||
    !posting.feeEffectiveAt ||
    !posting.feeStatementEntryId ||
    !posting.feeReviewedDigest
  )
    return null

  const total = posting.amountMinor + feeMinor
  if (total > 9_223_372_036_854_775_807n) return null
  const from =
    posting.effectiveAt < posting.feeEffectiveAt
      ? posting.effectiveAt
      : posting.feeEffectiveAt
  const credit = await lockReturnCredit(
    tx,
    context,
    from,
    [total, posting.amountMinor, feeMinor],
    total,
  )
  if (credit.status === "NO_COMBINED_CREDIT") return null

  const hold = async (outcome: ReturnType<typeof blocked>) => {
    const principal = previous.find((row) => row.kind === "PRINCIPAL_RETURN")
    const fee = previous.find((row) => row.kind === "FEE_REFUND")
    // An unresolved fee normally leaves the queue once the principal is
    // returned. Contradictory credits must keep a partial correction visible.
    if (Boolean(principal) !== Boolean(fee) && !payout.needsReview)
      await tx.connectedBankPayout.update({
        where: { id: payout.id },
        data: { needsReview: true },
        select: { id: true },
      })
    return {
      principal: principal
        ? corrected(principal, payout.currencyCode)
        : outcome,
      fee: fee ? corrected(fee, payout.currencyCode) : outcome,
    }
  }
  if (credit.status === "BLOCKED") return hold(credit)
  if (previous.length)
    return hold(
      blocked("A component of this payout already has a separate correction."),
    )
  if (
    payout.needsReview ||
    payout.financeConfirmedFeeMinor !== feeMinor ||
    !payout.financeConfirmedFeeAt
  )
    return hold(blocked("The combined credit needs a verified payout fee."))

  const principal = await reviewOriginalComponent(
    tx,
    context,
    "PRINCIPAL_RETURN",
  )
  if (principal.status !== "AVAILABLE") return hold(principal)
  const fee = await reviewOriginalComponent(tx, context, "FEE_REFUND")
  if (fee.status !== "AVAILABLE") return hold(fee)
  if (
    credit.evidence.occurredAt < principal.originalEffectiveAt ||
    credit.evidence.occurredAt < fee.originalEffectiveAt
  )
    return hold(blocked("The combined credit predates an original journal."))

  const saved = await applyCorrection(
    tx,
    actor,
    reviewComponent(context, principal, credit.evidence, fee),
    reviewComponent(context, fee, credit.evidence),
  )
  return {
    principal: corrected(saved, payout.currencyCode),
    fee: combinedFeeOutcome(saved, payout.currencyCode),
  }
}

/** Internal recovery, using the original approver's current Finance authority. */
export async function postVerifiedConnectedPayoutFinanceCorrections(
  db: PrismaClient,
  input: { tenantId: string; payoutId: string },
) {
  const payout = await db.connectedBankPayout.findFirst({
    where: {
      id: input.payoutId,
      tenantId: input.tenantId,
      status: "REVERSED_UNPOSTED",
      settledAt: { not: null },
      approvedByUserId: { not: null },
    },
    select: {
      approvedByUserId: true,
      financePosting: { select: { feeJournalId: true } },
    },
  })
  if (!payout?.approvedByUserId || !payout.financePosting) return null
  const membership = await db.membership.findFirst({
    where: {
      tenantId: input.tenantId,
      userId: payout.approvedByUserId,
      status: "ACTIVE",
      role: { in: [...CONNECTED_BANKING_FINANCE_ROLES] },
      tenant: {
        isActive: true,
        dataClassification: "LIVE",
        qaPurgeStartedAt: null,
      },
    },
    select: { role: true },
  })
  if (!membership) return null
  const actor = {
    tenantId: input.tenantId,
    actorUserId: payout.approvedByUserId,
    role: membership.role,
  }
  const first = await runInOwnTransaction(db, async (tx) => {
    const context = await lockPayoutReturn(tx, actor, input.payoutId)
    if (context.status !== "OPEN")
      return { principal: context, fee: null, checkSeparateFee: false }
    const previous = await readSavedCorrections(tx, context)
    const combined = await postCombinedCorrection(tx, actor, context, previous)
    if (combined) return { ...combined, checkSeparateFee: false }

    const principal = previous.find((row) => row.kind === "PRINCIPAL_RETURN")
    const fee = previous.find((row) => row.kind === "FEE_REFUND")
    return {
      principal: principal
        ? corrected(principal, context.payout.currencyCode)
        : await postSeparateCorrection(tx, actor, context, "PRINCIPAL_RETURN"),
      fee: fee ? corrected(fee, context.payout.currencyCode) : null,
      checkSeparateFee: Boolean(context.posting.feeJournalId && !fee),
    }
  })
  if (!first.checkSeparateFee)
    return { principal: first.principal, fee: first.fee }

  // Preserve the existing separate fee recovery when the provider books two
  // credits. Recheck for a combined credit added between those transactions.
  return runInOwnTransaction(db, async (tx) => {
    const context = await lockPayoutReturn(tx, actor, input.payoutId)
    if (context.status !== "OPEN")
      return { principal: first.principal, fee: context }
    const previous = await readSavedCorrections(tx, context)
    const combined = await postCombinedCorrection(tx, actor, context, previous)
    if (combined) return combined
    const fee = previous.find((row) => row.kind === "FEE_REFUND")
    return {
      principal: first.principal,
      fee: fee
        ? corrected(fee, context.payout.currencyCode)
        : await postSeparateCorrection(tx, actor, context, "FEE_REFUND"),
    }
  })
}

/** Queue candidates only from reference data authenticated by a statement read. */
export async function findConnectedPayoutsForStatementEvidence(
  db: PrismaClient,
  input: {
    tenantId: string
    connectionId: string
    connectionVersion: number
    references: string[]
  },
) {
  const references = [...new Set(input.references)]
    .filter((value) => /^[A-Za-z0-9_.|:-]{1,128}$/.test(value))
    .slice(0, 25)
  if (!references.length) return []
  const source = await db.bankConnection.findFirst({
    where: {
      id: input.connectionId,
      tenantId: input.tenantId,
      connectionVersion: input.connectionVersion,
      status: "CONNECTED",
      tenant: {
        isActive: true,
        dataClassification: "LIVE",
        qaPurgeStartedAt: null,
      },
    },
    select: { providerSourceFingerprint: true, environment: true },
  })
  if (
    !source?.providerSourceFingerprint ||
    !connectedFinanceEnvironmentMatches(source.environment)
  )
    return []
  const payouts = await db.connectedBankPayout.findMany({
    where: {
      tenantId: input.tenantId,
      sourceFingerprint: source.providerSourceFingerprint,
      status: { in: ["SUCCEEDED_UNPOSTED", "REVERSED_UNPOSTED"] },
      settledAt: { not: null },
      approvedByUserId: { not: null },
      submissionClaimedAt: { not: null },
      OR: [
        { providerReference: { in: references } },
        { providerTransferRef: { in: references } },
      ],
    },
    select: { id: true },
    orderBy: { id: "asc" },
    take: 25,
  })
  return payouts.map(({ id }) => id)
}
