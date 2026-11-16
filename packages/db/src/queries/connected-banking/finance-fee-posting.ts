import type { Prisma, PrismaClient } from "../../../generated/prisma/client"
import { lockFinanceBook } from "../finance/access"
import { financePostingCommandId } from "../finance/commands"
import { postFinanceJournalInTransaction } from "../finance/posting"
import { FinanceError, financePayloadHash } from "../finance/rules"
import { runInOwnTransaction } from "../own-transaction"
import {
  CONNECTED_BANKING_FINANCE_ROLES,
  lockConnectedBankingActor,
} from "./access"
import { ConnectedBankingDomainError } from "./errors"
import {
  assertConnectedFinanceAccess,
  connectedFinanceEnvironmentMatches,
  connectedFinanceTenantScope,
} from "./finance-source-link"
import { bankStatementObservationFingerprint } from "./statement-activity"

const feeSourceKind = "connected_bank_payout_fee"
const posted = { status: "POSTED" as const }
const alreadyRecorded = { status: "ALREADY_RECORDED" as const }
const review = { status: "REVIEW" as const }

type PayoutScope = { tenantId: string; payoutId: string }

function readPayout(tx: Prisma.TransactionClient, scope: PayoutScope) {
  return tx.connectedBankPayout.findFirst({
    where: { id: scope.payoutId, tenantId: scope.tenantId },
    select: {
      id: true,
      tenantId: true,
      provider: true,
      environment: true,
      providerReference: true,
      providerTransferRef: true,
      sourceFingerprint: true,
      status: true,
      needsReview: true,
      approvedAt: true,
      approvedByUserId: true,
      submissionClaimedAt: true,
      settledAt: true,
      currencyCode: true,
      amountMinor: true,
      feeLimitMinor: true,
      financeConfirmedFeeMinor: true,
      financeConfirmedFeeAt: true,
      financePosting: {
        select: {
          id: true,
          bookId: true,
          amountMinor: true,
          feeMinor: true,
          feeJournalId: true,
          bankAccountId: true,
          principalStatementEntryId: true,
          principalJournal: { select: { storeId: true } },
        },
      },
    },
  })
}

type Payout = NonNullable<Awaited<ReturnType<typeof readPayout>>>
type Posting = NonNullable<Payout["financePosting"]>

async function exactFeeDebit(
  tx: Prisma.TransactionClient,
  payout: Payout,
  posting: Posting,
  amount: bigint,
  notBefore: Date,
) {
  const references = [
    payout.providerReference,
    payout.providerTransferRef,
  ].filter((value): value is string => Boolean(value))
  const compatible = references.map((reference) => ({
    reference,
    fingerprint: bankStatementObservationFingerprint(
      payout,
      "reference",
      reference,
    ),
  }))
  const combined = payout.amountMinor + amount
  const where = {
    tenantId: payout.tenantId,
    sourceFingerprint: payout.sourceFingerprint,
    providerReferenceFingerprint: {
      in: compatible.map(({ fingerprint }) => fingerprint),
    },
    direction: "DEBIT",
    currencyCode: payout.currencyCode,
    occurredAt: { gte: notBefore, lte: new Date() },
    OR: [
      { amountMinor: amount, id: { not: posting.principalStatementEntryId } },
      ...(combined <= 9_223_372_036_854_775_807n
        ? [{ amountMinor: combined }]
        : []),
    ],
  } satisfies Prisma.BankStatementEntryWhereInput
  const select = {
    id: true,
    amountMinor: true,
    occurredAt: true,
    observedAt: true,
    identityStrength: true,
    evidenceConflictAt: true,
    providerReferenceFingerprint: true,
    providerTransactionFingerprint: true,
    financeMatch: { select: { id: true } },
  } as const
  const candidates = await tx.bankStatementEntry.findMany({
    where,
    select,
    take: 2,
  })
  if (candidates.length !== 1 || !candidates[0]) return null
  await tx.$queryRaw`SELECT "id" FROM "BankStatementEntry" WHERE "tenantId"=${payout.tenantId} AND "id"=${candidates[0].id} FOR UPDATE`
  const locked = await tx.bankStatementEntry.findMany({
    where,
    select,
    take: 2,
  })
  const row = locked[0]
  if (
    locked.length !== 1 ||
    !row ||
    row.id !== candidates[0].id ||
    row.identityStrength !== "STABLE" ||
    row.evidenceConflictAt ||
    row.financeMatch ||
    (row.amountMinor === combined &&
      row.id !== posting.principalStatementEntryId)
  )
    return null

  const reference = compatible.find(
    ({ fingerprint }) => fingerprint === row.providerReferenceFingerprint,
  )?.reference
  if (!reference) return null
  const [otherPayout, usedEvidence, manuallyMatched] = await Promise.all([
    tx.connectedBankPayout.findFirst({
      where: {
        tenantId: payout.tenantId,
        sourceFingerprint: payout.sourceFingerprint,
        id: { not: payout.id },
        OR: [
          { providerReference: reference },
          { providerTransferRef: reference },
        ],
      },
      select: { id: true },
    }),
    tx.connectedPayoutFinancePosting.findFirst({
      where: {
        tenantId: payout.tenantId,
        id: { not: posting.id },
        OR: [
          { principalStatementEntryId: row.id },
          { feeStatementEntryId: row.id },
        ],
      },
      select: { id: true },
    }),
    tx.financeBankStatementLine.findFirst({
      where: {
        bookId: posting.bookId,
        accountId: posting.bankAccountId,
        externalId: reference,
        amountMinor: -row.amountMinor,
        activeMatchId: { not: null },
      },
      select: { id: true },
    }),
  ])
  return otherPayout || usedEvidence || manuallyMatched ? null : row
}

/** Settle only the fee component of an already-posted payout. The same
 * Book and payout locks used for principal posting also serialize fee retries. */
export async function postConfirmedConnectedPayoutFee(
  db: PrismaClient,
  scope: PayoutScope,
) {
  try {
    return await runInOwnTransaction(db, async (tx) => {
      const initial = await readPayout(tx, scope)
      if (!initial?.approvedByUserId || !initial.financePosting) return review
      if (initial.financePosting.feeMinor !== null) return alreadyRecorded
      if (initial.financeConfirmedFeeMinor === null) return review

      const actorUserId = initial.approvedByUserId
      const membership = await tx.membership.findFirst({
        where: {
          tenantId: scope.tenantId,
          userId: actorUserId,
          status: "ACTIVE",
          role: { in: [...CONNECTED_BANKING_FINANCE_ROLES] },
        },
        select: { role: true },
      })
      if (!membership) return review
      const actor = {
        tenantId: scope.tenantId,
        actorUserId,
        role: membership.role,
      }
      assertConnectedFinanceAccess(actor)
      await lockConnectedBankingActor(
        tx,
        actor,
        CONNECTED_BANKING_FINANCE_ROLES,
      )
      const tenant = await tx.tenant.findFirst({
        where: {
          id: scope.tenantId,
          ...connectedFinanceTenantScope(actorUserId),
        },
        select: { id: true },
      })
      if (!tenant) return review

      const book = await lockFinanceBook(tx, {
        ...actor,
        bookId: initial.financePosting.bookId,
      })
      await tx.$queryRaw`SELECT "id" FROM "ConnectedBankPayout" WHERE "tenantId"=${scope.tenantId} AND "id"=${scope.payoutId} FOR UPDATE`
      const payout = await readPayout(tx, scope)
      const posting = payout?.financePosting
      if (
        !payout ||
        !posting ||
        posting.id !== initial.financePosting.id ||
        posting.bookId !== book.id ||
        posting.amountMinor !== payout.amountMinor ||
        payout.approvedByUserId !== actorUserId ||
        !payout.approvedAt ||
        !payout.submissionClaimedAt ||
        !payout.settledAt ||
        payout.needsReview ||
        !connectedFinanceEnvironmentMatches(payout.environment) ||
        payout.currencyCode !== book.currencyCode ||
        (payout.status !== "SUCCEEDED_UNPOSTED" &&
          payout.status !== "REVERSED_UNPOSTED")
      )
        return review
      if (posting.feeMinor !== null || posting.feeJournalId)
        return alreadyRecorded

      const amount = payout.financeConfirmedFeeMinor
      const confirmedAt = payout.financeConfirmedFeeAt
      if (
        amount === null ||
        amount < 0n ||
        !confirmedAt ||
        payout.feeLimitMinor === null ||
        amount > payout.feeLimitMinor
      )
        return review
      if (amount === 0n) {
        await tx.connectedPayoutFinancePosting.update({
          where: { id: posting.id },
          data: { feeMinor: 0n, feeEvidenceObservedAt: confirmedAt },
        })
        return posted
      }

      const evidence = await exactFeeDebit(
        tx,
        payout,
        posting,
        amount,
        payout.approvedAt,
      )
      if (!evidence) return review
      const category = await tx.financeAccount.findFirst({
        where: {
          bookId: book.id,
          code: "6000",
          kind: "EXPENSE",
          purpose: "OPERATING_EXPENSE",
          archivedAt: null,
        },
        select: { id: true },
      })
      if (!category) return review
      await postFinanceJournalInTransaction(tx, {
        ...actor,
        bookId: book.id,
        clientCommandId: financePostingCommandId(payout.id, feeSourceKind),
        sourceKind: feeSourceKind,
        sourceId: payout.id,
        description: "Connected bank payout fee",
        effectiveAt: evidence.occurredAt,
        storeId: posting.principalJournal.storeId ?? undefined,
        lines: [
          {
            accountId: category.id,
            side: "DEBIT",
            amountMinor: amount.toString(),
          },
          {
            accountId: posting.bankAccountId,
            side: "CREDIT",
            amountMinor: amount.toString(),
          },
        ],
      })
      const journal = await tx.financeJournalEntry.findUniqueOrThrow({
        where: {
          bookId_sourceKind_sourceId: {
            bookId: book.id,
            sourceKind: feeSourceKind,
            sourceId: payout.id,
          },
        },
        select: { id: true },
      })
      await tx.connectedPayoutFinancePosting.update({
        where: { id: posting.id },
        data: {
          feeAccountId: category.id,
          feeJournalId: journal.id,
          feeMinor: amount,
          feeStatementEntryId: evidence.id,
          feeEffectiveAt: evidence.occurredAt,
          feeEvidenceObservedAt: evidence.observedAt,
          feeReviewedDigest: financePayloadHash({
            payoutId: payout.id,
            amount,
            confirmedAt,
            evidence,
          }),
        },
      })
      return posted
    })
  } catch (error) {
    if (
      error instanceof ConnectedBankingDomainError ||
      error instanceof FinanceError
    )
      return review
    throw error
  }
}
