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

type CorrectionScope = {
  payoutId: string
  kind: ConnectedPayoutFinanceCorrectionKind
}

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
  currencyCode: true,
  amountMinor: true,
} as const satisfies Prisma.ConnectedBankPayoutSelect

const correctionSelect = {
  id: true,
  kind: true,
  statementEntryId: true,
  journalId: true,
  amountMinor: true,
  effectiveAt: true,
  reviewedDigest: true,
  reason: true,
} as const satisfies Prisma.ConnectedPayoutFinanceCorrectionSelect

function blocked(message: string) {
  return { status: "BLOCKED" as const, message }
}

function corrected(
  row: Prisma.ConnectedPayoutFinanceCorrectionGetPayload<{
    select: typeof correctionSelect
  }>,
  currencyCode: string,
) {
  return {
    status: "CORRECTED" as const,
    correctionId: row.id,
    kind: row.kind,
    statementEntryId: row.statementEntryId,
    journalId: row.journalId,
    amountMinor: row.amountMinor.toString(),
    currencyCode,
    effectiveAt: row.effectiveAt,
    reviewedDigest: row.reviewedDigest,
    reason: row.reason,
  }
}

async function reviewCorrection(
  tx: Prisma.TransactionClient,
  actor: ConnectedBankingActor,
  input: CorrectionScope,
) {
  assertConnectedFinanceAccess(actor)
  await lockConnectedBankingActor(tx, actor, CONNECTED_BANKING_FINANCE_ROLES)
  const tenant = await tx.tenant.findFirst({
    where: { id: actor.tenantId, dataClassification: "LIVE" },
    select: { id: true },
  })
  if (!tenant) throw connectedBankingRefusal.financeOnly()

  const scope = { tenantId: tenant.id, payoutId: input.payoutId }
  const posting = await tx.connectedPayoutFinancePosting.findFirst({
    where: scope,
  })
  const payoutQuery = {
    where: { id: input.payoutId, tenantId: tenant.id },
    select: payoutSelect,
  }
  if (!posting) {
    if (!(await tx.connectedBankPayout.findFirst(payoutQuery)))
      throw connectedBankingRefusal.notFound()
    return blocked(
      "This payout needs an original Finance posting before it can be corrected.",
    )
  }

  // Match the linked posting command's authority, Book and payout lock order.
  const book = await lockFinanceBook(tx, { ...actor, bookId: posting.bookId })
  await tx.$queryRaw`
    SELECT "id" FROM "ConnectedBankPayout"
    WHERE "id"=${input.payoutId} AND "tenantId"=${tenant.id} FOR UPDATE`
  const payout = await tx.connectedBankPayout.findFirst(payoutQuery)
  if (!payout) throw connectedBankingRefusal.notFound()
  if (!connectedFinanceEnvironmentMatches(payout.environment))
    return blocked("The payout belongs to another provider environment.")

  const existing = await tx.connectedPayoutFinanceCorrection.findFirst({
    where: { tenantId: tenant.id, postingId: posting.id, kind: input.kind },
    select: correctionSelect,
  })
  if (existing) return corrected(existing, payout.currencyCode)

  if (
    payout.status !== "REVERSED_UNPOSTED" ||
    !payout.reversedAt ||
    !payout.submissionClaimedAt ||
    !payout.settledAt
  )
    return blocked("The provider has not confirmed a reversal for this payout.")
  if (
    book.currencyCode !== payout.currencyCode ||
    posting.amountMinor !== payout.amountMinor
  )
    return blocked("The original Finance posting does not match this payout.")

  const principal = input.kind === "PRINCIPAL_RETURN"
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
  if (posting.amountMinor === posting.feeMinor)
    return blocked(
      "The statement cannot distinguish the principal credit from an equal fee credit.",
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

  const references = [
    payout.providerReference,
    payout.providerTransferRef,
  ].filter((value): value is string => Boolean(value))
  const evidenceReferences = references.map((value) =>
    bankStatementObservationFingerprint(payout, "reference", value),
  )
  const now = new Date()
  const evidenceRows = await tx.bankStatementEntry.findMany({
    where: {
      tenantId: tenant.id,
      sourceFingerprint: payout.sourceFingerprint,
      providerReferenceFingerprint: { in: evidenceReferences },
      direction: "CREDIT",
      currencyCode: payout.currencyCode,
      amountMinor: amount,
      occurredAt: { gte: original.effectiveAt, lte: now },
    },
    select: { id: true },
    take: 2,
  })
  if (evidenceRows.length !== 1 || !evidenceRows[0])
    return blocked(
      "Sync one matching statement credit to confirm the returned amount.",
    )

  // A concurrent statement sync can flag changed evidence. Read it again
  // after locking so no flagged or replaced proof can reach the journal.
  await tx.$queryRaw`
    SELECT "id" FROM "BankStatementEntry"
    WHERE "id"=${evidenceRows[0].id} AND "tenantId"=${tenant.id} FOR UPDATE`
  const evidence = await tx.bankStatementEntry.findFirst({
    where: {
      id: evidenceRows[0].id,
      tenantId: tenant.id,
      sourceFingerprint: payout.sourceFingerprint,
      direction: "CREDIT",
      currencyCode: payout.currencyCode,
      amountMinor: amount,
      identityStrength: "STABLE",
      evidenceConflictAt: null,
      providerReferenceFingerprint: { in: evidenceReferences },
      occurredAt: { gte: original.effectiveAt, lte: now },
    },
    select: {
      id: true,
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
        tenantId: tenant.id,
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

  const reviewedDigest = financePayloadHash({
    payoutId: payout.id,
    postingId: posting.id,
    kind: input.kind,
    originalJournalId: journalId,
    sourceFingerprint: payout.sourceFingerprint,
    amount,
    currencyCode: payout.currencyCode,
    evidence,
  })
  return {
    status: "AVAILABLE" as const,
    kind: input.kind,
    statementEntryId: evidence.id,
    effectiveAt: evidence.occurredAt,
    reviewedDigest,
    amountMinor: amount.toString(),
    currencyCode: payout.currencyCode,
    originalJournalId: journalId,
    originalSourceId: original.sourceId,
    originalSourceKind: original.sourceKind,
    posting,
    originalAccountId,
  }
}

type AvailableCorrection = Extract<
  Awaited<ReturnType<typeof reviewCorrection>>,
  { status: "AVAILABLE" }
>

async function applyCorrection(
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
  const journal = await tx.financeJournalEntry.findUniqueOrThrow({
    where: { reversalOfId: review.originalJournalId },
    select: { id: true },
  })
  const saved = await tx.connectedPayoutFinanceCorrection.create({
    data: {
      tenantId: actor.tenantId,
      postingId: posting.id,
      bookId: posting.bookId,
      kind: review.kind,
      statementEntryId: review.statementEntryId,
      journalId: journal.id,
      amountMinor: BigInt(review.amountMinor),
      effectiveAt: review.effectiveAt,
      reviewedDigest: review.reviewedDigest,
      reason,
      actorUserId: actor.actorUserId,
    },
    select: correctionSelect,
  })
  return corrected(saved, review.currencyCode)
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
  const postComponent = (kind: ConnectedPayoutFinanceCorrectionKind) =>
    runInOwnTransaction(db, async (tx) => {
      const review = await reviewCorrection(tx, actor, {
        payoutId: input.payoutId,
        kind,
      })
      if (review.status !== "AVAILABLE") return review
      return applyCorrection(
        tx,
        actor,
        review,
        "Verified return on the connected bank statement.",
      )
    })

  const principal = await postComponent("PRINCIPAL_RETURN")
  const fee = payout.financePosting.feeJournalId
    ? await postComponent("FEE_REFUND")
    : null
  return { principal, fee }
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
