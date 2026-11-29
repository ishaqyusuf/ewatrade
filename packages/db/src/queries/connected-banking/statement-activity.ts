import { createHash, randomUUID } from "node:crypto"
import { Prisma, type PrismaClient } from "../../../generated/prisma/client"
import { connectedBankingSourceFingerprint } from "../../connected-banking-vault"
import { runInOwnTransaction } from "../own-transaction"
import {
  CONNECTED_BANKING_FINANCE_ROLES,
  type ConnectedBankingActor,
  lockConnectedBankingActor,
} from "./access"
import { recordConnectedStatementActivity } from "./audit"
import { ConnectedBankingDomainError, connectedBankingRefusal } from "./errors"
import {
  connectedFinanceEnvironmentMatches,
  connectedFinanceTenantScope,
} from "./finance-source-link"

const DAY_MS = 86_400_000
const WINDOW_MS = 30 * DAY_MS
const OVERLAP_MS = 2 * DAY_MS
const LEASE_MS = 60_000
const ENTRY_PAGE_SIZE = 25

type StatementScope = ConnectedBankingActor & {
  connectionId: string
  connectionVersion: number
}

type Source = {
  status: string
  connectionVersion: number
  provider: "KUDA" | "MONNIFY"
  environment: "LIVE" | "TEST"
  sourceFingerprint: string
}

type ActiveSourceRow = Omit<Source, "sourceFingerprint"> & {
  sourceFingerprint: string | null
}

type StatementObservation = {
  providerTransactionId: string
  providerReference: string | null
  direction: "CREDIT" | "DEBIT"
  amountMinor: bigint
  currencyCode: "NGN"
  occurredAt: Date
  identityStrength: "STABLE" | "PROVISIONAL"
}

function connectionKey(input: StatementScope) {
  return { tenantId: input.tenantId, connectionId: input.connectionId }
}

async function lockActiveStatementSource(
  tx: Prisma.TransactionClient,
  input: StatementScope & { respectCooldown?: boolean },
) {
  await lockConnectedBankingActor(tx, input, CONNECTED_BANKING_FINANCE_ROLES)
  if (input.respectCooldown) {
    const tenant = await tx.tenant.findFirst({
      where: { id: input.tenantId, dataClassification: "LIVE" },
      select: { id: true },
    })
    if (!tenant) throw connectedBankingRefusal.financeOnly()
  }
  const [connection] = await tx.$queryRaw<ActiveSourceRow[]>`
    SELECT "status"::text, "connectionVersion", "provider"::text,
           "environment"::text, "providerSourceFingerprint" AS "sourceFingerprint"
    FROM "BankConnection"
    WHERE "id"=${input.connectionId} AND "tenantId"=${input.tenantId}
    FOR UPDATE`
  if (!connection) throw connectedBankingRefusal.notFound()
  if (connection.status !== "CONNECTED" || !connection.sourceFingerprint)
    throw connectedBankingRefusal.notConnected()
  if (connection.connectionVersion !== input.connectionVersion)
    throw connectedBankingRefusal.stale()
  return { ...connection, sourceFingerprint: connection.sourceFingerprint }
}

function startWindow(completedThrough: Date | null, now: Date) {
  if (!completedThrough)
    return { from: new Date(now.getTime() - WINDOW_MS), to: now }
  const from = new Date(
    Math.min(completedThrough.getTime(), now.getTime()) - OVERLAP_MS,
  )
  const to = new Date(Math.min(now.getTime(), from.getTime() + WINDOW_MS))
  return { from, to }
}

/** Claim one page. Network work runs after the transaction releases its locks. */
const financeMatchArgs = {
  select: {
    journalLineId: true,
    sourceLinkId: true,
    bookId: true,
    bankAccountId: true,
    journalLine: {
      select: {
        entry: { select: { reversal: { select: { id: true } } } },
      },
    },
  },
} as const

export async function claimBankStatementPage(
  db: PrismaClient,
  input: StatementScope & { now: Date; respectCooldown?: boolean },
) {
  return runInOwnTransaction(db, async (tx) => {
    const source = await lockActiveStatementSource(tx, input)
    const key = connectionKey(input)
    const where = { tenantId_connectionId: key }
    const current = await tx.bankStatementSync.findUnique({ where })
    const sameSource = current?.sourceFingerprint === source.sourceFingerprint
    const currentVersion =
      sameSource && current?.connectionVersion === input.connectionVersion
    if (
      currentVersion &&
      current?.leaseExpiresAt &&
      (current.leaseId || input.respectCooldown) &&
      current.leaseExpiresAt > input.now
    )
      return { status: "BUSY" as const }

    const completedThrough = sameSource
      ? (current?.completedThrough ?? null)
      : null
    const pendingWindow =
      currentVersion && current?.windowFrom && current.windowTo
        ? {
            from: current.windowFrom,
            to: current.windowTo,
            cursor: current.providerCursor,
          }
        : null
    const window = pendingWindow ?? {
      ...startWindow(completedThrough, input.now),
      cursor: null,
    }
    const leaseId = randomUUID()
    const data = {
      connectionVersion: input.connectionVersion,
      sourceFingerprint: source.sourceFingerprint,
      windowFrom: window.from,
      windowTo: window.to,
      providerCursor: window.cursor,
      completedThrough,
      leaseId,
      leaseExpiresAt: new Date(input.now.getTime() + LEASE_MS),
    }
    await tx.bankStatementSync.upsert({
      where,
      create: { ...key, ...data },
      update: data,
    })
    return { status: "CLAIMED" as const, leaseId, ...window }
  })
}

/** Clear only this claim. Its cursor stays available for an explicit retry. */
export async function releaseBankStatementPage(
  db: PrismaClient,
  input: StatementScope & { leaseId: string },
) {
  await db.bankStatementSync.updateMany({
    where: {
      ...connectionKey(input),
      connectionVersion: input.connectionVersion,
      leaseId: input.leaseId,
    },
    // The deadline is also a durable throttle for provider callbacks. Manual
    // refresh only waits while a live claim ID is present.
    data: { leaseId: null },
  })
}

export function bankStatementObservationFingerprint(
  source: Pick<Source, "provider" | "environment" | "sourceFingerprint">,
  domain: "entry" | "provisional-entry" | "reference",
  value: string,
) {
  const digest = createHash("sha256")
    .update(JSON.stringify([source.sourceFingerprint, value]))
    .digest("hex")
  return connectedBankingSourceFingerprint({
    provider: source.provider,
    environment: source.environment,
    providerSourceId: `statement-${domain}:${digest}`,
  })
}

/** Return-like credits need review before a financial correction. */
export async function findStatementDebitsWithReturnEvidence(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  scope: { tenantId: string; sourceFingerprint: string },
  debitIds: string[],
) {
  if (!debitIds.length) return new Set<string>()
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT debit."id"
    FROM "BankStatementEntry" AS debit
    WHERE debit."tenantId"=${scope.tenantId}
      AND debit."sourceFingerprint"=${scope.sourceFingerprint}
      AND debit."id" IN (${Prisma.join(debitIds)})
      AND debit."direction"='DEBIT'
      AND EXISTS (
        SELECT 1 FROM "BankStatementEntry" AS credit
        WHERE credit."tenantId"=debit."tenantId"
          AND credit."sourceFingerprint"=debit."sourceFingerprint"
          AND credit."providerReferenceFingerprint"=debit."providerReferenceFingerprint"
          AND credit."direction"='CREDIT'
          AND credit."identityStrength"='STABLE'
          AND credit."currencyCode"=debit."currencyCode"
          AND credit."amountMinor" >= debit."amountMinor"
          AND credit."occurredAt" >= debit."occurredAt"
      )`
  return new Set(rows.map(({ id }) => id))
}

/** Commit evidence and the next cursor together under current source authority. */
export async function completeBankStatementPage(
  db: PrismaClient,
  input: StatementScope & {
    leaseId: string
    nextCursor: string | null
    entries: StatementObservation[]
    now: Date
    respectCooldown?: boolean
  },
) {
  return runInOwnTransaction(db, async (tx) => {
    const source = await lockActiveStatementSource(tx, input)
    const key = connectionKey(input)
    const where = { tenantId_connectionId: key }
    const checkpoint = await tx.bankStatementSync.findUnique({ where })
    if (
      !checkpoint?.windowFrom ||
      !checkpoint.windowTo ||
      checkpoint.connectionVersion !== input.connectionVersion ||
      checkpoint.sourceFingerprint !== source.sourceFingerprint ||
      checkpoint.leaseId !== input.leaseId ||
      !checkpoint.leaseExpiresAt ||
      checkpoint.leaseExpiresAt <= input.now
    )
      throw connectedBankingRefusal.stale()

    const scope = {
      tenantId: input.tenantId,
      sourceFingerprint: source.sourceFingerprint,
    }
    const observations = input.entries.map((row) => {
      // An instrument may be reused. Keep provisional rows distinct by their observed facts.
      const provisional = row.identityStrength === "PROVISIONAL"
      const transactionId = provisional
        ? JSON.stringify([
            row.providerTransactionId,
            row.occurredAt,
            row.direction,
            row.amountMinor.toString(),
          ])
        : row.providerTransactionId
      return {
        providerTransactionFingerprint: bankStatementObservationFingerprint(
          source,
          provisional ? "provisional-entry" : "entry",
          transactionId,
        ),
        providerReferenceFingerprint: row.providerReference
          ? bankStatementObservationFingerprint(
              source,
              "reference",
              row.providerReference,
            )
          : null,
        identityStrength: row.identityStrength,
        direction: row.direction,
        amountMinor: row.amountMinor,
        currencyCode: row.currencyCode,
        occurredAt: row.occurredAt,
      }
    })
    const existing = await tx.bankStatementEntry.findMany({
      where: {
        ...scope,
        providerTransactionFingerprint: {
          in: observations.map((row) => row.providerTransactionFingerprint),
        },
      },
    })
    const byFingerprint = new Map(
      existing.map((entry) => [entry.providerTransactionFingerprint, entry]),
    )
    const newEntries = new Map<
      string,
      (typeof observations)[number] & { evidenceConflictAt: Date | null }
    >()
    const conflictIds = new Set<string>()
    const referenceUpdates = new Map<string, string>()
    let conflicts = 0
    for (const observed of observations) {
      const fingerprint = observed.providerTransactionFingerprint
      const saved = byFingerprint.get(fingerprint)
      const previous = saved ?? newEntries.get(fingerprint)
      if (!previous) {
        newEntries.set(fingerprint, { ...observed, evidenceConflictAt: null })
        continue
      }
      if (previous.evidenceConflictAt) continue
      const priorReference = previous.providerReferenceFingerprint
      const observedReference = observed.providerReferenceFingerprint
      const changed =
        previous.direction !== observed.direction ||
        previous.amountMinor !== observed.amountMinor ||
        previous.currencyCode !== observed.currencyCode ||
        previous.occurredAt.getTime() !== observed.occurredAt.getTime() ||
        Boolean(
          priorReference &&
            observedReference &&
            priorReference !== observedReference,
        )
      if (changed) {
        previous.evidenceConflictAt = input.now
        if (saved) {
          conflictIds.add(saved.id)
          referenceUpdates.delete(saved.id)
        }
        conflicts++
      } else if (!priorReference && observedReference) {
        previous.providerReferenceFingerprint = observedReference
        if (saved) referenceUpdates.set(saved.id, observedReference)
      }
    }
    if (newEntries.size)
      await tx.bankStatementEntry.createMany({
        data: Array.from(newEntries.values(), (observed) => ({
          ...key,
          ...scope,
          ...observed,
          connectionVersion: input.connectionVersion,
          observedAt: input.now,
        })),
      })
    if (conflictIds.size)
      await tx.bankStatementEntry.updateMany({
        where: { ...scope, id: { in: [...conflictIds] } },
        data: { evidenceConflictAt: input.now },
      })
    for (const [id, providerReferenceFingerprint] of referenceUpdates)
      await tx.bankStatementEntry.update({
        where: { id },
        data: { providerReferenceFingerprint },
      })

    const hasMore = input.nextCursor !== null
    const completedThrough = hasMore
      ? checkpoint.completedThrough
      : checkpoint.completedThrough &&
          checkpoint.completedThrough > checkpoint.windowTo
        ? checkpoint.completedThrough
        : checkpoint.windowTo
    await tx.bankStatementSync.update({
      where,
      data: {
        providerCursor: input.nextCursor,
        windowFrom: hasMore ? checkpoint.windowFrom : null,
        windowTo: hasMore ? checkpoint.windowTo : null,
        completedThrough,
        leaseId: null,
      },
    })
    // After the initial backfill, first discovery is what matters. A delayed
    // provider posting can have an older booking date inside the overlap.
    const newActivityCount = checkpoint.completedThrough
      ? [...newEntries.values()].filter(
          (entry) =>
            entry.identityStrength === "STABLE" && !entry.evidenceConflictAt,
        ).length
      : 0
    if (newActivityCount)
      await recordConnectedStatementActivity(tx, {
        ...key,
        leaseId: input.leaseId,
        provider: source.provider,
        count: newActivityCount,
        occurredAt: input.now,
      })
    return {
      status: "IMPORTED" as const,
      imported: newEntries.size,
      conflicts,
      hasMore,
      completedThrough,
    }
  })
}

export async function readBankStatementEntries(
  db: PrismaClient,
  input: StatementScope & { cursor?: string; includeFinanceMatching?: boolean },
) {
  return runInOwnTransaction(db, async (tx) => {
    const source = await lockActiveStatementSource(tx, input)
    const scope = {
      tenantId: input.tenantId,
      sourceFingerprint: source.sourceFingerprint,
    }
    const anchor = input.cursor
      ? await tx.bankStatementEntry.findFirst({
          where: { ...scope, id: input.cursor },
          select: { id: true, occurredAt: true },
        })
      : null
    if (input.cursor && !anchor)
      throw new ConnectedBankingDomainError(
        "BAD_REQUEST",
        "Reload statement entries and try again.",
      )

    const showFinanceMatching =
      input.includeFinanceMatching === true &&
      connectedFinanceEnvironmentMatches(source.environment)
    const activeFinanceLink = showFinanceMatching
      ? await tx.connectedBankFinanceLink.findFirst({
          where: {
            ...scope,
            provider: source.provider,
            environment: source.environment,
            book: {
              currencyCode: "NGN",
              tenant: connectedFinanceTenantScope(input.actorUserId),
            },
            bankAccount: { archivedAt: null, kind: "ASSET", purpose: "BANK" },
          },
          select: { id: true, bookId: true, bankAccountId: true },
        })
      : null
    const rows = await tx.bankStatementEntry.findMany({
      where: {
        ...scope,
        ...(anchor
          ? {
              OR: [
                { occurredAt: { lt: anchor.occurredAt } },
                { occurredAt: anchor.occurredAt, id: { lt: anchor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      take: ENTRY_PAGE_SIZE + 1,
      select: {
        id: true,
        identityStrength: true,
        direction: true,
        amountMinor: true,
        currencyCode: true,
        occurredAt: true,
        observedAt: true,
        evidenceConflictAt: true,
        providerReferenceFingerprint: true,
        purpose: true,
        reviewedAt: true,
        annotationUpdatedAt: true,
        // Always selected so the nested type survives; hidden below when
        // the viewer can't see Finance matching.
        financeMatch: financeMatchArgs,
        connectedPayoutPrincipal: showFinanceMatching
          ? { select: { id: true } }
          : false,
        connectedPayoutFee: showFinanceMatching
          ? { select: { id: true } }
          : false,
      },
    })
    const checkpoint = await tx.bankStatementSync.findUnique({
      where: { tenantId_connectionId: connectionKey(input) },
      select: { completedThrough: true, sourceFingerprint: true },
    })
    const page = rows
      .slice(0, ENTRY_PAGE_SIZE)
      .map((row) =>
        showFinanceMatching ? row : { ...row, financeMatch: null },
      )
    const returnedDebitIds = await findStatementDebitsWithReturnEvidence(
      tx,
      scope,
      page.flatMap((row) =>
        row.financeMatch && row.providerReferenceFingerprint ? [row.id] : [],
      ),
    )
    return {
      entries: page.map(
        ({
          amountMinor,
          providerReferenceFingerprint,
          financeMatch,
          connectedPayoutPrincipal,
          connectedPayoutFee,
          ...row
        }) => ({
          ...row,
          amountMinor: amountMinor.toString(),
          hasProviderReference: providerReferenceFingerprint !== null,
          financeMatch: financeMatch
            ? {
                paymentId: financeMatch.journalLineId,
                needsReview: Boolean(
                  !activeFinanceLink ||
                    financeMatch.sourceLinkId !== activeFinanceLink.id ||
                    financeMatch.bookId !== activeFinanceLink.bookId ||
                    financeMatch.bankAccountId !==
                      activeFinanceLink.bankAccountId ||
                    row.evidenceConflictAt ||
                    financeMatch.journalLine.entry.reversal ||
                    returnedDebitIds.has(row.id),
                ),
              }
            : null,
          canMatchFinancePayment: Boolean(
            activeFinanceLink &&
              row.direction === "DEBIT" &&
              row.identityStrength === "STABLE" &&
              row.currencyCode === "NGN" &&
              amountMinor > 0n &&
              !row.evidenceConflictAt &&
              !financeMatch &&
              !connectedPayoutPrincipal &&
              !connectedPayoutFee,
          ),
        }),
      ),
      nextCursor:
        rows.length > ENTRY_PAGE_SIZE ? (page.at(-1)?.id ?? null) : null,
      completedThrough:
        checkpoint?.sourceFingerprint === source.sourceFingerprint
          ? checkpoint.completedThrough
          : null,
    }
  })
}

/** User annotations leave all provider evidence and Finance journals untouched. */
export function annotateBankStatementEntry(
  db: PrismaClient,
  input: StatementScope & {
    entryId: string
    purpose: string | null
    reviewed: boolean
    expectedUpdatedAt: Date | null
  },
) {
  return runInOwnTransaction(db, async (tx) => {
    const source = await lockActiveStatementSource(tx, input)
    const where = {
      id: input.entryId,
      tenantId: input.tenantId,
      sourceFingerprint: source.sourceFingerprint,
    }
    const entry = await tx.bankStatementEntry.findFirst({
      where,
      select: { reviewedAt: true, annotationUpdatedAt: true },
    })
    if (!entry) throw connectedBankingRefusal.notFound()
    if (
      entry.annotationUpdatedAt?.getTime() !==
      input.expectedUpdatedAt?.getTime()
    )
      throw new ConnectedBankingDomainError(
        "STALE_CONNECTION",
        "This transaction review changed. Reload the activity and try again.",
      )
    const purpose = input.purpose?.trim() || null
    if (purpose && purpose.length > 200)
      throw new ConnectedBankingDomainError(
        "BAD_REQUEST",
        "Enter a purpose of 200 characters or fewer.",
      )
    const now = new Date()
    return tx.bankStatementEntry.update({
      where,
      data: {
        purpose,
        reviewedAt: input.reviewed ? (entry.reviewedAt ?? now) : null,
        annotationUpdatedAt: now,
        annotationUpdatedByUserId: input.actorUserId,
      },
      select: {
        id: true,
        purpose: true,
        reviewedAt: true,
        annotationUpdatedAt: true,
      },
    })
  })
}
