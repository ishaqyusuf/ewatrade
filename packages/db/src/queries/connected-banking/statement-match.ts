import type { Prisma, PrismaClient } from "../../../generated/prisma/client"
import { lockFinanceBook } from "../finance/access"
import { FinanceError } from "../finance/rules"
import { runInOwnTransaction } from "../own-transaction"
import {
  assertRetailOpsPlanIdFeature,
  getRetailOpsOwnerPlanId,
  resolveRetailOpsPlanId,
  retailOpsPlanFeaturesSelect,
} from "../retail-ops-subscriptions"
import {
  CONNECTED_BANKING_FINANCE_ROLES,
  type ConnectedBankingActor,
  lockConnectedBankingActor,
} from "./access"
import { connectedBankingRefusal } from "./errors"
import {
  type ConnectedFinanceSource,
  assertConnectedFinanceAccess,
  connectedFinanceEnvironmentMatches,
  connectedFinanceTenantScope,
  financeAccountMatchesBankSource,
  readConnectedFinanceSourceLink,
} from "./finance-source-link"
import { bankStatementObservationFingerprint } from "./statement-activity"

const REVIEW_WINDOW_MS = 7 * 86_400_000
const CANDIDATE_LIMIT = 50
const EVIDENCE_LIMIT = 1_000
const PAYMENT_SOURCES = [
  "TRANSFER",
  "OWNER_WITHDRAWAL",
  "BILL_PAYMENT",
  "PURCHASE_PAYMENT",
  "SUPPLIER_ADVANCE",
  "SUPPLIER_OPENING_PAYMENT",
  "CUSTOMER_HELD_CREDIT_REFUND",
]
const UNRECONCILED_PAYOUT_STATES = [
  "SUBMITTING",
  "PENDING",
  "AWAITING_PROVIDER_AUTHORIZATION",
  "UNKNOWN",
  "SUCCEEDED_UNPOSTED",
  "REVERSED_UNPOSTED",
] as const

type StatementScope = {
  connectionId: string
  connectionVersion: number
  entryId: string
}

type Reader = Pick<
  Prisma.TransactionClient,
  "bankStatementEntry" | "connectedBankPayout" | "financeBankStatementLine"
>

const paymentSelect = {
  id: true,
  entry: {
    select: {
      description: true,
      effectiveAt: true,
      sequence: true,
      sourceKind: true,
    },
  },
} satisfies Prisma.FinanceJournalLineSelect

function paymentView(line: {
  id: string
  entry: {
    description: string
    effectiveAt: Date
    sequence: bigint
    sourceKind: string
  }
}) {
  return {
    paymentId: line.id,
    description: line.entry.description,
    effectiveAt: line.entry.effectiveAt.toISOString(),
    sequence: line.entry.sequence.toString(),
    sourceKind: line.entry.sourceKind,
  }
}

async function readScopedConnection(
  db: PrismaClient | Prisma.TransactionClient,
  actor: ConnectedBankingActor,
  input: StatementScope,
) {
  const row = await db.bankConnection.findFirst({
    where: {
      tenantId: actor.tenantId,
      id: input.connectionId,
      tenant: connectedFinanceTenantScope(actor.actorUserId),
    },
    select: {
      connectionVersion: true,
      status: true,
      provider: true,
      environment: true,
      providerSourceFingerprint: true,
      bankName: true,
      tenant: { select: retailOpsPlanFeaturesSelect },
    },
  })
  if (!row) throw connectedBankingRefusal.notFound()
  if (row.connectionVersion !== input.connectionVersion)
    throw connectedBankingRefusal.stale()
  if (
    row.status !== "CONNECTED" ||
    !row.providerSourceFingerprint ||
    !connectedFinanceEnvironmentMatches(row.environment)
  )
    throw connectedBankingRefusal.notConnected()
  const source = {
    tenantId: actor.tenantId,
    provider: row.provider,
    environment: row.environment,
    sourceFingerprint: row.providerSourceFingerprint,
  } satisfies ConnectedFinanceSource
  return { source, bankName: row.bankName, tenant: row.tenant }
}

async function assertMatchEntitlement(
  db: PrismaClient | Prisma.TransactionClient,
  tenantId: string,
  tenant: Awaited<ReturnType<typeof readScopedConnection>>["tenant"],
) {
  assertRetailOpsPlanIdFeature(
    resolveRetailOpsPlanId({
      ...tenant,
      ownerPlanId: await getRetailOpsOwnerPlanId(db, tenantId),
    }),
    "finance",
  )
}

function readScopedEntry(
  db: Reader,
  source: ConnectedFinanceSource,
  entryId: string,
) {
  return db.bankStatementEntry.findFirst({
    where: { id: entryId, ...statementSourceScope(source) },
    select: {
      id: true,
      amountMinor: true,
      occurredAt: true,
      direction: true,
      currencyCode: true,
      identityStrength: true,
      evidenceConflictAt: true,
      providerReferenceFingerprint: true,
      providerTransactionFingerprint: true,
      connectedPayoutPrincipal: { select: { id: true } },
      connectedPayoutFee: { select: { id: true } },
      financeMatch: {
        select: {
          journalLine: { select: paymentSelect },
          bookId: true,
          bankAccountId: true,
          sourceLinkId: true,
          sourceLinkRevision: true,
        },
      },
    },
  })
}

type Entry = NonNullable<Awaited<ReturnType<typeof readScopedEntry>>>
type AccountScope = { bookId: string; bankAccountId: string }

function statementSourceScope(source: ConnectedFinanceSource) {
  return {
    tenantId: source.tenantId,
    sourceFingerprint: source.sourceFingerprint,
  }
}

function matchesProviderIdentity(
  source: ConnectedFinanceSource,
  entry: Pick<
    Entry,
    "providerTransactionFingerprint" | "providerReferenceFingerprint"
  >,
  reference: string,
) {
  return (
    entry.providerTransactionFingerprint ===
      bankStatementObservationFingerprint(source, "entry", reference) ||
    entry.providerReferenceFingerprint ===
      bankStatementObservationFingerprint(source, "reference", reference)
  )
}

function eligibleLink(
  source: ConnectedFinanceSource,
  bankName: string | null,
  link: Awaited<ReturnType<typeof readConnectedFinanceSourceLink>>,
) {
  if (
    !link?.bankAccountId ||
    !link.bankAccount ||
    link.book.currencyCode !== "NGN" ||
    link.bankAccount.archivedAt ||
    link.bankAccount.kind !== "ASSET" ||
    link.bankAccount.purpose !== "BANK" ||
    !financeAccountMatchesBankSource(source, link.bankAccount, bankName)
  )
    return null
  return {
    id: link.id,
    revision: link.revision,
    bookId: link.bookId,
    bankAccountId: link.bankAccountId,
  }
}

async function availableDebit(
  db: Reader,
  source: ConnectedFinanceSource,
  account: AccountScope,
  entry: Entry,
  bookStartsAt: Date,
  now: Date,
) {
  if (
    entry.identityStrength !== "STABLE" ||
    entry.evidenceConflictAt ||
    entry.direction !== "DEBIT" ||
    entry.currencyCode !== "NGN" ||
    entry.amountMinor <= 0n ||
    entry.occurredAt < bookStartsAt ||
    entry.occurredAt > now ||
    entry.connectedPayoutPrincipal ||
    entry.connectedPayoutFee
  )
    return false

  const nearbyFrom = new Date(entry.occurredAt.getTime() - REVIEW_WINDOW_MS)
  const [csvDebits, payouts, returned] = await Promise.all([
    db.financeBankStatementLine.findMany({
      where: {
        bookId: account.bookId,
        accountId: account.bankAccountId,
        activeMatchId: { not: null },
        amountMinor: -entry.amountMinor,
        statement: { currencyCode: entry.currencyCode },
      },
      select: { externalId: true },
      take: EVIDENCE_LIMIT + 1,
    }),
    db.connectedBankPayout.findMany({
      where: {
        ...statementSourceScope(source),
        provider: source.provider,
        environment: source.environment,
        currencyCode: entry.currencyCode,
        approvedAt: { lte: entry.occurredAt },
        submissionClaimedAt: { not: null },
        OR: [
          { submissionClaimedAt: { gte: nearbyFrom } },
          { settledAt: { gte: nearbyFrom } },
          {
            status: { in: [...UNRECONCILED_PAYOUT_STATES] },
            financePosting: { is: null },
          },
        ],
      },
      select: {
        providerReference: true,
        providerTransferRef: true,
        status: true,
        amountMinor: true,
        feeLimitMinor: true,
        submissionClaimedAt: true,
        financePosting: { select: { id: true } },
      },
      take: EVIDENCE_LIMIT + 1,
    }),
    entry.providerReferenceFingerprint
      ? db.bankStatementEntry.findFirst({
          where: {
            ...statementSourceScope(source),
            providerReferenceFingerprint: entry.providerReferenceFingerprint,
            identityStrength: "STABLE",
            direction: "CREDIT",
            currencyCode: entry.currencyCode,
            amountMinor: { gte: entry.amountMinor },
            occurredAt: { gte: entry.occurredAt },
          },
          select: { id: true },
        })
      : null,
  ])
  if (
    csvDebits.length > EVIDENCE_LIMIT ||
    payouts.length > EVIDENCE_LIMIT ||
    returned ||
    csvDebits.some(({ externalId }) =>
      matchesProviderIdentity(source, entry, externalId),
    )
  )
    return false

  return !payouts.some(
    (payout) =>
      matchesProviderIdentity(source, entry, payout.providerReference) ||
      (payout.providerTransferRef &&
        matchesProviderIdentity(source, entry, payout.providerTransferRef)) ||
      (!payout.financePosting &&
        payout.submissionClaimedAt &&
        payout.submissionClaimedAt >= nearbyFrom &&
        UNRECONCILED_PAYOUT_STATES.some((status) => status === payout.status) &&
        (entry.amountMinor === payout.amountMinor ||
          (entry.amountMinor > payout.amountMinor &&
            entry.amountMinor <=
              payout.amountMinor + (payout.feeLimitMinor ?? 0n)))),
  )
}

function eligiblePaymentWhere(
  account: AccountScope,
  entry: Entry,
  bookStartsAt: Date,
  now: Date,
): Prisma.FinanceJournalLineWhereInput {
  return {
    bookId: account.bookId,
    accountId: account.bankAccountId,
    debitMinor: 0n,
    creditMinor: entry.amountMinor,
    activeBankMatchId: null,
    connectedBankStatementMatch: { is: null },
    entry: {
      sourceKind: { in: PAYMENT_SOURCES },
      reversalOfId: null,
      reversal: { is: null },
      connectedPayoutPrincipal: { is: null },
      connectedPayoutFee: { is: null },
      settledPayout: { is: null },
      effectiveAt: {
        gte: new Date(
          Math.max(
            bookStartsAt.getTime(),
            entry.occurredAt.getTime() - REVIEW_WINDOW_MS,
          ),
        ),
        lte: new Date(
          Math.min(now.getTime(), entry.occurredAt.getTime() + REVIEW_WINDOW_MS),
        ),
      },
    },
  }
}

function matchConflict() {
  return new FinanceError(
    "CONFLICT",
    "This bank debit or Finance payment is no longer available for matching.",
  )
}

export async function listConnectedStatementMatchCandidates(
  db: PrismaClient,
  actor: ConnectedBankingActor,
  input: StatementScope & { cursor?: string },
) {
  assertConnectedFinanceAccess(actor)
  const { source, bankName, tenant } = await readScopedConnection(
    db,
    actor,
    input,
  )
  await assertMatchEntitlement(db, actor.tenantId, tenant)
  const [entry, sourceLink] = await Promise.all([
    readScopedEntry(db, source, input.entryId),
    readConnectedFinanceSourceLink(db, source),
  ])
  if (!entry) throw connectedBankingRefusal.notFound()
  const link = eligibleLink(source, bankName, sourceLink)
  const linkedMatch = entry.financeMatch
  const match =
    link &&
    linkedMatch?.sourceLinkId === link.id &&
    linkedMatch.bookId === link.bookId &&
    linkedMatch.bankAccountId === link.bankAccountId
      ? paymentView(linkedMatch.journalLine)
      : null
  const empty = {
    linkRevision: link?.revision ?? null,
    match,
    candidates: [],
    candidatesTruncated: false,
    nextCursor: null,
  }
  if (!link || entry.financeMatch) return empty

  const book = await db.financeBook.findUnique({
    where: { tenantId_id: { tenantId: actor.tenantId, id: link.bookId } },
    select: { startsAt: true },
  })
  const now = new Date()
  if (
    !book ||
    !(await availableDebit(db, source, link, entry, book.startsAt, now))
  )
    return empty

  const eligible = eligiblePaymentWhere(link, entry, book.startsAt, now)
  const anchor = input.cursor
    ? await db.financeJournalLine.findFirst({
        where: { ...eligible, id: input.cursor },
        select: paymentSelect,
      })
    : null
  if (input.cursor && !anchor) throw matchConflict()
  const candidates = await db.financeJournalLine.findMany({
    where: {
      ...eligible,
      ...(anchor
        ? {
            OR: [
              { entry: { effectiveAt: { lt: anchor.entry.effectiveAt } } },
              {
                entry: { effectiveAt: anchor.entry.effectiveAt },
                id: { gt: anchor.id },
              },
            ],
          }
        : {}),
    },
    select: paymentSelect,
    orderBy: [{ entry: { effectiveAt: "desc" } }, { id: "asc" }],
    take: CANDIDATE_LIMIT + 1,
  })
  const page = candidates.slice(0, CANDIDATE_LIMIT)
  const candidatesTruncated = candidates.length > CANDIDATE_LIMIT
  return {
    ...empty,
    candidates: page.map(paymentView),
    candidatesTruncated,
    nextCursor: candidatesTruncated ? (page.at(-1)?.id ?? null) : null,
  }
}

/** Associate one booked debit with one existing outgoing ledger line. */
export async function matchConnectedStatementDebit(
  db: PrismaClient,
  actor: ConnectedBankingActor,
  input: StatementScope & {
    paymentId: string
    expectedLinkRevision: number
  },
) {
  assertConnectedFinanceAccess(actor)
  return runInOwnTransaction(db, async (tx) => {
    await lockConnectedBankingActor(tx, actor, CONNECTED_BANKING_FINANCE_ROLES)
    const initialConnection = await readScopedConnection(tx, actor, input)
    const initialLink = await readConnectedFinanceSourceLink(
      tx,
      initialConnection.source,
    )
    if (!initialLink) throw matchConflict()
    const book = await lockFinanceBook(tx, {
      ...actor,
      bookId: initialLink.bookId,
    })
    await tx.$queryRaw`SELECT "id" FROM "BankConnection" WHERE "tenantId"=${actor.tenantId} AND "id"=${input.connectionId} FOR SHARE`
    const { source, bankName, tenant } = await readScopedConnection(
      tx,
      actor,
      input,
    )
    await assertMatchEntitlement(tx, actor.tenantId, tenant)
    const sourceLink = await readConnectedFinanceSourceLink(tx, source)
    if (sourceLink?.bookId !== book.id || !sourceLink.bankAccountId)
      throw matchConflict()
    await tx.$queryRaw`SELECT "id" FROM "FinanceAccount" WHERE "bookId"=${book.id} AND "id"=${sourceLink.bankAccountId} FOR SHARE`
    const link = eligibleLink(
      source,
      bankName,
      await readConnectedFinanceSourceLink(tx, source),
    )
    if (!link || link.revision !== input.expectedLinkRevision)
      throw matchConflict()

    await tx.$queryRaw`SELECT "id" FROM "BankStatementEntry" WHERE "tenantId"=${source.tenantId} AND "sourceFingerprint"=${source.sourceFingerprint} AND "id"=${input.entryId} FOR UPDATE`
    const entry = await readScopedEntry(tx, source, input.entryId)
    if (!entry) throw connectedBankingRefusal.notFound()
    if (entry.financeMatch) {
      if (
        entry.financeMatch.sourceLinkId === link.id &&
        entry.financeMatch.sourceLinkRevision === link.revision &&
        entry.financeMatch.journalLine.id === input.paymentId
      )
        return paymentView(entry.financeMatch.journalLine)
      throw matchConflict()
    }

    const now = new Date()
    if (!(await availableDebit(tx, source, link, entry, book.startsAt, now)))
      throw matchConflict()
    const line = await tx.financeJournalLine.findFirst({
      where: {
        ...eligiblePaymentWhere(link, entry, book.startsAt, now),
        id: input.paymentId,
      },
      select: paymentSelect,
    })
    if (!line) throw matchConflict()
    await tx.connectedBankStatementMatch.create({
      data: {
        tenantId: actor.tenantId,
        statementEntryId: entry.id,
        sourceLinkId: link.id,
        sourceLinkRevision: link.revision,
        bookId: book.id,
        bankAccountId: link.bankAccountId,
        journalLineId: line.id,
        actorUserId: actor.actorUserId,
      },
      select: { id: true },
    })
    return paymentView(line)
  })
}

/** CSV matching also holds the Book lock, so either evidence path can claim a
 * bank debit once even if the CSV includes the provider reference. */
export async function assertCsvDebitsHaveNoConnectedMatch(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string
    bookId: string
    bankAccountId: string
    rows: Array<{ amountMinor: bigint; externalId: string }>
  },
) {
  const debits = input.rows.filter((row) => row.amountMinor < 0n)
  if (!debits.length) return
  const sources = await tx.connectedBankFinanceLink.findMany({
    where: {
      tenantId: input.tenantId,
      bookId: input.bookId,
      statementMatches: { some: { bankAccountId: input.bankAccountId } },
    },
    select: {
      tenantId: true,
      provider: true,
      environment: true,
      sourceFingerprint: true,
    },
  })
  for (const source of sources) {
    const fingerprints = debits.flatMap(({ amountMinor, externalId }) => [
      {
        amountMinor: -amountMinor,
        providerReferenceFingerprint: bankStatementObservationFingerprint(
          source,
          "reference",
          externalId,
        ),
      },
      {
        amountMinor: -amountMinor,
        providerTransactionFingerprint: bankStatementObservationFingerprint(
          source,
          "entry",
          externalId,
        ),
      },
    ])
    const conflict = await tx.bankStatementEntry.findFirst({
      where: {
        ...statementSourceScope(source),
        direction: "DEBIT",
        financeMatch: {
          is: { bookId: input.bookId, bankAccountId: input.bankAccountId },
        },
        OR: fingerprints,
      },
      select: { id: true },
    })
    if (conflict)
      throw new FinanceError(
        "CONFLICT",
        "This debit is already matched in the connected bank account.",
      )
  }
}
