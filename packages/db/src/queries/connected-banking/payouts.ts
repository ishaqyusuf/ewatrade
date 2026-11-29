import { createHash, randomUUID } from "node:crypto"
import { Prisma, type PrismaClient } from "../../../generated/prisma/client"
import {
  connectedPayoutRequestFingerprint,
  openConnectedPayoutDestination,
  sealConnectedPayoutDestination,
} from "../../connected-banking-vault"
import { isConnectedBankingCapabilityEnabled } from "../connected-banking-launch-gate"
import { lockFinanceBook } from "../finance/access"
import { financePayloadHash } from "../finance/rules"
import { runInOwnTransaction } from "../own-transaction"
import {
  CONNECTED_BANKING_FINANCE_ROLES,
  CONNECTED_BANKING_OWNER_ROLES,
  type ConnectedBankingActor,
  assertConnectedBankingRole,
  lockConnectedBankingActor,
} from "./access"
import { readAssistantPayoutDraft } from "./assistant-payout-draft"
import { recordConnectedPayoutResultActivity } from "./audit"
import { ConnectedBankingDomainError, connectedBankingRefusal } from "./errors"
import {
  type ConnectedPayoutFinanceRequest,
  assertConnectedPayoutFinanceBinding,
  assertUnlinkedPayoutSource,
  bindConnectedPayoutFinanceInstruction,
  requireConnectedPayoutFinanceInstruction,
} from "./finance-posting"
import {
  payoutFinanceSummary,
  payoutFinanceSummarySelect,
} from "./payout-finance-status"

const RESERVING = [
  "SUBMITTING",
  "PENDING",
  "AWAITING_PROVIDER_AUTHORIZATION",
  "UNKNOWN",
] as const

export const CONNECTED_PAYOUT_REVIEW_TTL_MS = 5 * 60_000
export const CONNECTED_PAYOUT_SESSION_AGE_MS = 15 * 60_000
const DISPATCH_TTL_MS = 2 * 60_000
const BALANCE_MAX_AGE_MS = 20_000
const RECONCILIATION_INTERVAL_MS = 2 * 60_000
const PAYOUT_RECOVERY_LIMIT = 8
const MAX_INT64 = 9_223_372_036_854_775_807n

type ActorInput = ConnectedBankingActor & { payoutId: string }
type Tx = Prisma.TransactionClient
type Scope = { tenantId: string; payoutId: string }

const viewSelect = {
  id: true,
  connectionId: true,
  connectionVersion: true,
  provider: true,
  environment: true,
  providerReference: true,
  reviewDigest: true,
  bankCode: true,
  bankName: true,
  accountName: true,
  accountSuffix: true,
  purpose: true,
  currencyCode: true,
  amountMinor: true,
  feeLimitMinor: true,
  providerFeeMinor: true,
  financeInstruction: true,
  financeConfirmedFeeMinor: true,
  financePosting: { select: payoutFinanceSummarySelect },
  status: true,
  expiresAt: true,
  approvedAt: true,
  dispatchDeadline: true,
  submissionClaimedAt: true,
  providerAuthorizationClaimedAt: true,
  approvedByUserId: true,
  settledAt: true,
  reversedAt: true,
  needsReview: true,
  createdAt: true,
} as const satisfies Prisma.ConnectedBankPayoutSelect
type ViewRow = Prisma.ConnectedBankPayoutGetPayload<{
  select: typeof viewSelect
}>

function payoutView(row: ViewRow, now: Date, actorUserId: string) {
  const approvalExpired =
    row.status === "APPROVED" &&
    !row.submissionClaimedAt &&
    (!row.dispatchDeadline || row.dispatchDeadline <= now)
  return {
    id: row.id,
    connectionId: row.connectionId,
    connectionVersion: row.connectionVersion,
    provider: row.provider,
    environment: row.environment,
    providerReference: row.providerReference,
    reviewDigest: row.reviewDigest,
    bankCode: row.bankCode,
    bankName: row.bankName,
    accountName: row.accountName,
    accountSuffix: row.accountSuffix,
    purpose: row.purpose,
    currencyCode: row.currencyCode,
    amountMinor: row.amountMinor.toString(),
    feeLimitMinor: row.feeLimitMinor?.toString() ?? null,
    providerFeeMinor: row.providerFeeMinor?.toString() ?? null,
    hasFinanceIntent: row.financeInstruction !== null,
    finance: payoutFinanceSummary(row),
    status: approvalExpired ? ("BLOCKED" as const) : row.status,
    expiresAt: row.expiresAt,
    approvedAt: row.approvedAt,
    dispatchDeadline: row.dispatchDeadline,
    submissionClaimedAt: row.submissionClaimedAt,
    providerAuthorizationClaimedAt: row.providerAuthorizationClaimedAt,
    canAuthorizeProvider:
      row.provider === "MONNIFY" &&
      row.status === "AWAITING_PROVIDER_AUTHORIZATION" &&
      row.submissionClaimedAt !== null &&
      row.providerAuthorizationClaimedAt === null &&
      row.feeLimitMinor !== null &&
      !row.needsReview &&
      row.approvedByUserId === actorUserId,
    settledAt: row.settledAt,
    reversedAt: row.reversedAt,
    needsReview: row.needsReview,
    createdAt: row.createdAt,
    expired: row.status === "REVIEWED" && row.expiresAt <= now,
  }
}

function refuse(message: string) {
  return new ConnectedBankingDomainError("BAD_REQUEST", message)
}

function activeFinanceTenant(actorUserId: string) {
  return {
    isActive: true,
    qaPurgeStartedAt: null,
    dataClassification: "LIVE",
    users: {
      some: {
        userId: actorUserId,
        status: "ACTIVE",
        role: { in: [...CONNECTED_BANKING_FINANCE_ROLES] },
      },
    },
  } satisfies Prisma.TenantWhereInput
}

async function payoutSourceFilter(
  db: PrismaClient,
  input: { tenantId: string; connectionId: string },
  tenant: Prisma.TenantWhereInput,
) {
  const source = await db.bankConnection.findFirst({
    where: { id: input.connectionId, tenantId: input.tenantId, tenant },
    select: { providerSourceFingerprint: true },
  })
  if (!source) throw connectedBankingRefusal.notFound()
  return source.providerSourceFingerprint
    ? { sourceFingerprint: source.providerSourceFingerprint }
    : { connectionId: input.connectionId }
}

export async function getConnectedPayout(
  db: PrismaClient,
  input: ActorInput & { connectionId?: string },
  now = new Date(),
) {
  assertConnectedBankingRole(input, CONNECTED_BANKING_FINANCE_ROLES)
  const tenant = activeFinanceTenant(input.actorUserId)
  const row = await db.connectedBankPayout.findFirst({
    where: {
      id: input.payoutId,
      tenantId: input.tenantId,
      tenant,
      ...(input.connectionId
        ? await payoutSourceFilter(
            db,
            { tenantId: input.tenantId, connectionId: input.connectionId },
            tenant,
          )
        : {}),
    },
    select: viewSelect,
  })
  if (!row) throw connectedBankingRefusal.notFound()
  return payoutView(row, now, input.actorUserId)
}

export async function listConnectedPayouts(
  db: PrismaClient,
  input: ConnectedBankingActor & { connectionId: string },
  now = new Date(),
) {
  assertConnectedBankingRole(input, CONNECTED_BANKING_FINANCE_ROLES)
  const tenant = activeFinanceTenant(input.actorUserId)
  const sourceFilter = await payoutSourceFilter(db, input, tenant)
  const rows = await db.connectedBankPayout.findMany({
    where: {
      tenantId: input.tenantId,
      tenant,
      ...sourceFilter,
    },
    select: viewSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 20,
  })
  return rows.map((row) => payoutView(row, now, input.actorUserId))
}

export async function readConnectedPayoutControl(
  db: PrismaClient,
  actor: ConnectedBankingActor,
) {
  assertConnectedBankingRole(actor, CONNECTED_BANKING_FINANCE_ROLES)
  const setting = await db.businessPayoutSetting.findFirst({
    where: {
      tenantId: actor.tenantId,
      tenant: activeFinanceTenant(actor.actorUserId),
    },
    select: { payoutsStopped: true },
  })
  return { stopped: setting?.payoutsStopped !== false }
}

export async function setConnectedPayoutControl(
  db: PrismaClient,
  input: ConnectedBankingActor & {
    connectionId: string
    connectionVersion: number
    stopped: boolean
  },
) {
  return runInOwnTransaction(db, async (tx) => {
    await lockConnectedBankingActor(tx, input, CONNECTED_BANKING_OWNER_ROLES)
    await lockPayoutActor(tx, input)
    if (!input.stopped) {
      const source = await lockSource(tx, input)
      if (
        !isConnectedBankingCapabilityEnabled({
          tenantId: input.tenantId,
          provider: source.provider,
          environment: source.environment,
          capability: "payouts",
        })
      )
        throw refuse("Payouts are unavailable for this connection.")
    }

    const setting = {
      payoutsStopped: input.stopped,
      stoppedAt: input.stopped ? new Date() : null,
      stoppedByUserId: input.stopped ? input.actorUserId : null,
      stopReason: input.stopped ? "owner_stopped_connected_payouts" : null,
    }
    await tx.businessPayoutSetting.upsert({
      where: { tenantId: input.tenantId },
      create: { tenantId: input.tenantId, ...setting },
      update: setting,
      select: { tenantId: true },
    })
    return { stopped: input.stopped }
  })
}

/** Internal runner input contains identifiers only. Reconstruct persisted authority. */
export async function getConnectedPayoutDispatchActor(
  db: PrismaClient,
  input: Scope,
) {
  return getPayoutRunnerActor(db, input, ["APPROVED"])
}

export async function getConnectedPayoutObservationActor(
  db: PrismaClient,
  input: Scope,
) {
  return getPayoutRunnerActor(db, input, RESERVING, true)
}

const unsettledFinanceObservation: Prisma.ConnectedBankPayoutWhereInput = {
  status: "SUCCEEDED_UNPOSTED",
  financeInstruction: { not: Prisma.DbNull },
  needsReview: false,
  OR: [
    { financePosting: { is: null } },
    {
      financeConfirmedFeeMinor: { gt: 0n },
      financePosting: { is: { feeJournalId: null } },
    },
  ],
}

/** Clear only expired, unclaimed approvals. Submitted references stay reserved. */
export async function expireConnectedPayoutApprovals(
  db: PrismaClient,
  input: { tenantIds: string[]; environment: "TEST" | "LIVE"; now: Date },
) {
  if (!input.tenantIds.length) return 0
  return db.$executeRaw`
    WITH expired AS (
      SELECT payout."id" FROM "ConnectedBankPayout" payout
      JOIN "Tenant" tenant ON tenant."id" = payout."tenantId"
      WHERE payout."tenantId" IN (${Prisma.join(input.tenantIds)})
        AND payout."environment" = ${input.environment}::"ConnectedBankingEnvironment"
        AND payout."status" = 'APPROVED'
        AND payout."submissionClaimedAt" IS NULL
        AND (payout."dispatchDeadline" IS NULL OR payout."dispatchDeadline" <= ${input.now})
        AND tenant."isActive" = true AND tenant."dataClassification" = 'LIVE'
        AND tenant."qaPurgeStartedAt" IS NULL
      ORDER BY payout."dispatchDeadline" ASC NULLS FIRST, payout."id"
      LIMIT ${PAYOUT_RECOVERY_LIMIT} FOR UPDATE OF payout SKIP LOCKED
    )
    UPDATE "ConnectedBankPayout" payout
    SET "status" = 'BLOCKED', "destinationEnvelope" = NULL,
        "destinationKeyId" = NULL, "updatedAt" = ${input.now}
    FROM expired WHERE payout."id" = expired."id"`
}

/** A short recovery window for already claimed transfers. The payout API
 * still rechecks current identity, source and cooldown before contacting a bank. */
export async function listConnectedPayoutObservationRecovery(
  db: PrismaClient,
  input: { tenantIds: string[]; environment: "TEST" | "LIVE"; now: Date },
) {
  if (!input.tenantIds.length) return []
  const dueBefore = new Date(input.now.getTime() - 5 * 60_000)
  const since = new Date(input.now.getTime() - 30 * 60_000)
  return db.connectedBankPayout.findMany({
    where: {
      tenantId: { in: input.tenantIds },
      environment: input.environment,
      approvedByUserId: { not: null },
      submissionClaimedAt: { gte: since, lte: dueBefore },
      tenant: {
        isActive: true,
        dataClassification: "LIVE",
        qaPurgeStartedAt: null,
      },
      AND: [
        {
          OR: [
            { lastReconciliationAt: null },
            { lastReconciliationAt: { lte: dueBefore } },
          ],
        },
        {
          OR: [
            { providerAuthorizationClaimedAt: null },
            { providerAuthorizationClaimedAt: { lte: dueBefore } },
          ],
        },
        {
          OR: [{ status: { in: [...RESERVING] } }, unsettledFinanceObservation],
        },
      ],
    },
    orderBy: [
      { lastReconciliationAt: { sort: "asc", nulls: "first" } },
      { submissionClaimedAt: "asc" },
      { id: "asc" },
    ],
    take: PAYOUT_RECOVERY_LIMIT,
    select: { id: true, tenantId: true, lastReconciliationAt: true },
  })
}

async function getPayoutRunnerActor(
  db: PrismaClient,
  input: Scope,
  states: readonly ViewRow["status"][],
  includeUnpostedFinance = false,
) {
  const row = await db.connectedBankPayout.findFirst({
    where: {
      id: input.payoutId,
      tenantId: input.tenantId,
      OR: [
        { status: { in: [...states] } },
        ...(includeUnpostedFinance ? [unsettledFinanceObservation] : []),
      ],
      tenant: {
        isActive: true,
        dataClassification: "LIVE",
        qaPurgeStartedAt: null,
      },
    },
    select: { approvedByUserId: true },
  })
  if (!row?.approvedByUserId) return null
  const membership = await db.membership.findFirst({
    where: {
      tenantId: input.tenantId,
      userId: row.approvedByUserId,
      status: "ACTIVE",
      role: { in: [...CONNECTED_BANKING_FINANCE_ROLES] },
    },
    select: { role: true },
  })
  return membership
    ? {
        tenantId: input.tenantId,
        actorUserId: row.approvedByUserId,
        role: membership.role,
      }
    : null
}

async function lockPayoutActor(tx: Tx, actor: ConnectedBankingActor) {
  await lockConnectedBankingActor(tx, actor, CONNECTED_BANKING_FINANCE_ROLES)
  const tenant = await tx.tenant.findFirst({
    where: { id: actor.tenantId, dataClassification: "LIVE" },
    select: { id: true },
  })
  if (!tenant) throw connectedBankingRefusal.notFound()
}

export type ConnectedPayoutReviewRequest = ConnectedBankingActor & {
  connectionId: string
  connectionVersion: number
  clientIntentId: string
  bankCode: string
  accountNumber: string
  narration: string
  amountMinor: bigint
  finance?: ConnectedPayoutFinanceRequest
  assistantDraft?: { draftId: string; storeId: string }
}

function fingerprint(input: ConnectedPayoutReviewRequest) {
  return connectedPayoutRequestFingerprint([
    input.tenantId,
    input.actorUserId,
    input.connectionId,
    String(input.connectionVersion),
    input.clientIntentId,
    input.bankCode,
    input.accountNumber,
    input.amountMinor.toString(),
    input.narration,
    ...(input.finance
      ? [
          input.finance.kind,
          input.finance.bookId,
          input.finance.accountId,
          input.finance.description,
          input.finance.kind === "TRANSFER"
            ? input.finance.destinationAccountId
            : "",
          ...(input.finance.kind !== "TRANSFER" &&
          input.finance.kind !== "OWNER_WITHDRAWAL"
            ? [financePayloadHash(input.finance)]
            : []),
        ]
      : []),
  ])
}

async function findReview(
  db: PrismaClient | Tx,
  input: ConnectedPayoutReviewRequest,
) {
  return db.connectedBankPayout.findFirst({
    where: {
      tenantId: input.tenantId,
      clientIntentId: input.clientIntentId,
      createdByUserId: input.actorUserId,
      tenant: activeFinanceTenant(input.actorUserId),
    },
    select: { ...viewSelect, requestFingerprint: true },
  })
}

export async function replayConnectedPayoutReview(
  db: PrismaClient,
  input: ConnectedPayoutReviewRequest,
  now: Date,
) {
  assertConnectedBankingRole(input, CONNECTED_BANKING_FINANCE_ROLES)
  const existing = await findReview(db, input)
  if (!existing) return null
  return exactReview(existing, fingerprint(input), now, input.actorUserId)
}

function exactReview(
  row: ViewRow & { requestFingerprint: string },
  requestFingerprint: string,
  now: Date,
  actorUserId: string,
) {
  if (row.requestFingerprint !== requestFingerprint)
    throw refuse("This review ID already belongs to different payout details.")
  return payoutView(row, now, actorUserId)
}

async function lockSource(
  tx: Tx,
  input: { tenantId: string; connectionId: string; connectionVersion: number },
) {
  // Membership is checked before this lock. Connection lifecycle takes it in
  // the same order. Mutations compare the durable version again under lock.
  const [row] = await tx.$queryRaw<
    Array<{
      id: string
      provider: "KUDA" | "MONNIFY"
      environment: "TEST" | "LIVE"
      providerSourceFingerprint: string
    }>
  >`
    SELECT "id", "provider"::text, "environment"::text, "providerSourceFingerprint"
    FROM "BankConnection"
    WHERE "tenantId"=${input.tenantId} AND "id"=${input.connectionId}
      AND "connectionVersion"=${input.connectionVersion}
      AND "status"='CONNECTED' AND "providerSourceFingerprint" IS NOT NULL
    FOR UPDATE`
  if (!row) throw connectedBankingRefusal.stale()
  return row
}

type AvailableBalance = { amountMinor: bigint; fetchedAt: Date }

async function requireFunds(
  tx: Tx,
  input: {
    tenantId: string
    sourceFingerprint: string
    payoutId?: string
    amountMinor: bigint
    feeLimitMinor: bigint | null
    balance: AvailableBalance
    now: Date
  },
) {
  const age = input.now.getTime() - input.balance.fetchedAt.getTime()
  if (!Number.isFinite(age) || age < 0 || age > BALANCE_MAX_AGE_MS)
    throw refuse(
      "The bank balance expired. Try again to check available funds.",
    )
  const inFlight = await tx.connectedBankPayout.aggregate({
    where: {
      tenantId: input.tenantId,
      sourceFingerprint: input.sourceFingerprint,
      OR: [
        { status: { in: [...RESERVING] } },
        { status: "APPROVED", dispatchDeadline: { gt: input.now } },
      ],
      ...(input.payoutId && { id: { not: input.payoutId } }),
    },
    _sum: { amountMinor: true, feeLimitMinor: true },
  })
  const reserved =
    (inFlight._sum.amountMinor ?? 0n) + (inFlight._sum.feeLimitMinor ?? 0n)
  if (
    input.balance.amountMinor - reserved <
    input.amountMinor + (input.feeLimitMinor ?? 0n)
  )
    throw refuse(
      "The bank account does not have enough available funds for this payout.",
    )
}

export async function prepareConnectedPayout(
  db: PrismaClient,
  input: ConnectedPayoutReviewRequest & {
    accountName: string
    bankName: string
    lookupReference: string | null
    feeLimitMinor: bigint | null
    quoteExpiresAt: Date | null
    balance: AvailableBalance
    now: Date
  },
) {
  const requestFingerprint = fingerprint(input)
  return runInOwnTransaction(db, async (tx) => {
    await lockPayoutActor(tx, input)
    if (input.assistantDraft) {
      const draft = await readAssistantPayoutDraft(
        tx,
        { ...input, storeId: input.assistantDraft.storeId },
        input.assistantDraft.draftId,
      )
      if (draft.clientIntentId !== input.clientIntentId)
        throw connectedBankingRefusal.notFound()
    }
    if (input.finance)
      await lockFinanceBook(tx, { ...input, bookId: input.finance.bookId })
    const source = await lockSource(tx, input)
    const existing = await findReview(tx, input)
    if (existing)
      return exactReview(
        existing,
        requestFingerprint,
        input.now,
        input.actorUserId,
      )
    const financeSource = {
      tenantId: input.tenantId,
      provider: source.provider,
      environment: source.environment,
      sourceFingerprint: source.providerSourceFingerprint,
    }
    if (!input.finance) await assertUnlinkedPayoutSource(tx, financeSource)
    const financeInstruction = input.finance
      ? await bindConnectedPayoutFinanceInstruction(tx, {
          ...financeSource,
          actorUserId: input.actorUserId,
          request: input.finance,
          receivedBankName: input.bankName,
          receivedAccountNumber: input.accountNumber,
          amountMinor: input.amountMinor,
          now: input.now,
        })
      : null
    // A second connection ID cannot target the same active provider source.
    await requireFunds(tx, {
      ...input,
      sourceFingerprint: source.providerSourceFingerprint,
    })
    const id = randomUUID()
    const providerReference = `EWA${id.replaceAll("-", "")}`
    const expiresAt = new Date(
      Math.min(
        input.now.getTime() + CONNECTED_PAYOUT_REVIEW_TTL_MS,
        input.quoteExpiresAt?.getTime() ?? Number.POSITIVE_INFINITY,
      ),
    )
    if (expiresAt <= input.now)
      throw refuse("The payout quote expired. Review this payout again.")
    const destination = sealConnectedPayoutDestination(
      {
        accountNumber: input.accountNumber,
        lookupReference: input.lookupReference,
        narration: input.narration,
      },
      {
        tenantId: input.tenantId,
        id,
        connectionVersion: input.connectionVersion,
      },
    )
    const reviewDigest = createHash("sha256")
      .update(
        JSON.stringify([
          id,
          providerReference,
          requestFingerprint,
          source.providerSourceFingerprint,
          input.bankName,
          input.accountName,
          input.feeLimitMinor?.toString() ?? null,
          expiresAt.toISOString(),
          ...(financeInstruction ? [financeInstruction] : []),
        ]),
      )
      .digest("hex")
    const row = await tx.connectedBankPayout.create({
      data: {
        id,
        tenantId: input.tenantId,
        connectionId: input.connectionId,
        connectionVersion: input.connectionVersion,
        provider: source.provider,
        environment: source.environment,
        sourceFingerprint: source.providerSourceFingerprint,
        clientIntentId: input.clientIntentId,
        createdByUserId: input.actorUserId,
        requestFingerprint,
        reviewDigest,
        providerReference,
        bankCode: input.bankCode,
        bankName: input.bankName,
        accountName: input.accountName,
        accountSuffix: input.accountNumber.slice(-4),
        destinationEnvelope: destination.envelope,
        destinationKeyId: destination.keyId,
        amountMinor: input.amountMinor,
        feeLimitMinor: input.feeLimitMinor,
        expiresAt,
        ...(financeInstruction ? { financeInstruction } : {}),
      },
      select: viewSelect,
    })
    return payoutView(row, input.now, input.actorUserId)
  })
}

type SessionBinding = { id: string; token?: string }

async function hasFreshPayoutSession(
  tx: Tx,
  input: { actorUserId: string; session: SessionBinding; now: Date },
) {
  const { actorUserId, session, now } = input
  if (!session.id || session.token?.startsWith("qas_")) return false
  const row = await tx.session.findFirst({
    where: {
      id: session.id,
      ...(session.token && { token: session.token }),
      userId: actorUserId,
      createdAt: {
        gte: new Date(now.getTime() - CONNECTED_PAYOUT_SESSION_AGE_MS),
        lte: now,
      },
      expiresAt: { gt: now },
      qaAuthorizationId: null,
      qaTenantId: null,
      qaMembershipId: null,
      qaStoreId: null,
    },
    select: { id: true },
  })
  return row !== null
}

async function requireDispatchEnabled(tx: Tx, tenantId: string) {
  // An explicit open row is required. Lock it against a concurrent stop.
  const [setting] = await tx.$queryRaw<Array<{ payoutsStopped: boolean }>>`
    SELECT "payoutsStopped" FROM "BusinessPayoutSetting"
    WHERE "tenantId"=${tenantId} FOR SHARE`
  if (setting?.payoutsStopped !== false)
    throw refuse("Payout execution is unavailable for this business.")
}

async function lockPayout(tx: Tx, input: Scope) {
  const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "ConnectedBankPayout"
    WHERE "tenantId"=${input.tenantId} AND "id"=${input.payoutId} FOR UPDATE`
  if (!locked) throw connectedBankingRefusal.notFound()
  return tx.connectedBankPayout.findUniqueOrThrow({
    where: { id: locked.id },
    include: { financePosting: { select: payoutFinanceSummarySelect } },
  })
}

/** Acquire the Book before the payout source, preserving Finance link lock order. */
async function lockBoundPayoutFinanceBook(tx: Tx, input: ActorInput) {
  const payout = await tx.connectedBankPayout.findFirst({
    where: { id: input.payoutId, tenantId: input.tenantId },
    select: { financeInstruction: true },
  })
  const instruction = requireConnectedPayoutFinanceInstruction(
    payout?.financeInstruction,
  )
  if (instruction)
    await lockFinanceBook(tx, { ...input, bookId: instruction.bookId })
}

export async function approveConnectedPayout(
  db: PrismaClient,
  input: ActorInput & {
    connectionId: string
    connectionVersion: number
    reviewDigest: string
    session: { id: string; token: string }
    balance: AvailableBalance
    quoteExpiresAt: Date
    now: Date
  },
) {
  return runInOwnTransaction(db, async (tx) => {
    await lockPayoutActor(tx, input)
    await lockBoundPayoutFinanceBook(tx, input)
    await requireDispatchEnabled(tx, input.tenantId)
    const source = await lockSource(tx, input)
    const row = await lockPayout(tx, input)
    if (
      row.reviewDigest !== input.reviewDigest ||
      row.connectionId !== source.id ||
      row.connectionVersion !== input.connectionVersion ||
      row.sourceFingerprint !== source.providerSourceFingerprint
    )
      throw refuse("This payout review changed. Open the current details.")
    if (row.status !== "REVIEWED")
      return payoutView(row, input.now, input.actorUserId)
    if (
      row.expiresAt <= input.now ||
      input.quoteExpiresAt <= input.now ||
      row.feeLimitMinor == null ||
      !row.destinationEnvelope ||
      !row.destinationKeyId
    )
      throw refuse("Review the recipient and a confirmed fee before approving.")
    if (!input.session.token || !(await hasFreshPayoutSession(tx, input)))
      throw new ConnectedBankingDomainError(
        "FORBIDDEN",
        "Sign in again before approving this exact payout.",
      )
    await assertConnectedPayoutFinanceBinding(tx, {
      ...row,
      actorUserId: input.actorUserId,
      now: input.now,
    })
    await requireFunds(tx, {
      ...input,
      sourceFingerprint: row.sourceFingerprint,
      amountMinor: row.amountMinor,
      feeLimitMinor: row.feeLimitMinor,
    })
    const approved = await tx.connectedBankPayout.update({
      where: { id: row.id },
      data: {
        status: "APPROVED",
        approvedByUserId: input.actorUserId,
        approvedSessionId: input.session.id,
        approvedAt: input.now,
        dispatchDeadline: new Date(
          Math.min(
            row.expiresAt.getTime(),
            input.quoteExpiresAt.getTime(),
            input.now.getTime() + DISPATCH_TTL_MS,
          ),
        ),
      },
      select: viewSelect,
    })
    return payoutView(approved, input.now, input.actorUserId)
  })
}

export async function claimConnectedPayoutDispatch(
  db: PrismaClient,
  input: ActorInput & {
    connectionId: string
    connectionVersion: number
    balance: AvailableBalance
    quoteExpiresAt: Date
    now: Date
  },
) {
  return runInOwnTransaction(db, async (tx) => {
    await lockPayoutActor(tx, input)
    await lockBoundPayoutFinanceBook(tx, input)
    await requireDispatchEnabled(tx, input.tenantId)
    const source = await lockSource(tx, input)
    const row = await lockPayout(tx, input)
    if (row.status !== "APPROVED" || row.submissionClaimedAt) return null
    if (
      row.approvedByUserId !== input.actorUserId ||
      row.connectionId !== source.id ||
      row.connectionVersion !== input.connectionVersion ||
      row.sourceFingerprint !== source.providerSourceFingerprint
    )
      throw connectedBankingRefusal.stale()
    if (
      !row.dispatchDeadline ||
      row.dispatchDeadline <= input.now ||
      input.quoteExpiresAt <= input.now ||
      !row.approvedSessionId ||
      row.feeLimitMinor == null ||
      !row.destinationEnvelope ||
      !row.destinationKeyId ||
      !(await hasFreshPayoutSession(tx, {
        ...input,
        session: { id: row.approvedSessionId },
      }))
    ) {
      await tx.connectedBankPayout.update({
        where: { id: row.id },
        data: {
          status: "BLOCKED",
          destinationEnvelope: null,
          destinationKeyId: null,
        },
        select: { id: true },
      })
      return null
    }
    await assertConnectedPayoutFinanceBinding(tx, {
      ...row,
      actorUserId: input.actorUserId,
      now: input.now,
    })
    await requireFunds(tx, {
      ...input,
      sourceFingerprint: row.sourceFingerprint,
      amountMinor: row.amountMinor,
      feeLimitMinor: row.feeLimitMinor,
    })
    const destination = openConnectedPayoutDestination(
      row.destinationEnvelope,
      row.destinationKeyId,
      row,
    )
    // Only the committed claimant receives the destination; subsequent
    // workers reconcile the immutable reference without creating a new send.
    await tx.connectedBankPayout.update({
      where: { id: row.id },
      data: {
        status: "SUBMITTING",
        submissionClaimedAt: input.now,
        destinationEnvelope: null,
        destinationKeyId: null,
      },
      select: { id: true },
    })
    return {
      reference: row.providerReference,
      amountMinor: row.amountMinor,
      bankCode: row.bankCode,
      accountName: row.accountName,
      ...destination,
    }
  })
}

/** Claim one provider authorization for an existing submitted transfer. */
export async function claimConnectedPayoutProviderAuthorization(
  db: PrismaClient,
  input: ActorInput & {
    connectionId: string
    connectionVersion: number
    reviewDigest: string
    providerReference: string
    providerTransferRef: string | null
    amountMinor: bigint
    providerFeeMinor: bigint | null
    session: { id: string; token: string }
    quoteExpiresAt: Date
    observedAt: Date
    now: Date
  },
) {
  return runInOwnTransaction(db, async (tx) => {
    await lockPayoutActor(tx, input)
    await lockBoundPayoutFinanceBook(tx, input)
    await requireDispatchEnabled(tx, input.tenantId)
    const source = await lockSource(tx, input)
    const row = await lockPayout(tx, input)
    if (
      row.provider !== "MONNIFY" ||
      source.provider !== row.provider ||
      source.environment !== row.environment ||
      row.connectionId !== source.id ||
      row.connectionVersion !== input.connectionVersion ||
      row.sourceFingerprint !== source.providerSourceFingerprint ||
      row.reviewDigest !== input.reviewDigest ||
      row.providerReference !== input.providerReference ||
      row.amountMinor !== input.amountMinor ||
      (row.providerTransferRef &&
        row.providerTransferRef !== input.providerTransferRef)
    )
      throw connectedBankingRefusal.stale()
    if (
      !isConnectedBankingCapabilityEnabled({
        tenantId: input.tenantId,
        provider: source.provider,
        environment: source.environment,
        capability: "payouts",
      }) ||
      !isConnectedBankingCapabilityEnabled({
        tenantId: input.tenantId,
        provider: source.provider,
        environment: source.environment,
        capability: "payout_provider_authorization",
      }) ||
      row.status !== "AWAITING_PROVIDER_AUTHORIZATION" ||
      row.submissionClaimedAt === null ||
      row.providerAuthorizationClaimedAt !== null ||
      row.feeLimitMinor === null ||
      row.needsReview ||
      input.quoteExpiresAt <= input.now ||
      (row.lastObservedAt && row.lastObservedAt > input.observedAt) ||
      (input.providerFeeMinor !== null &&
        (input.providerFeeMinor < 0n ||
          input.providerFeeMinor > row.feeLimitMinor))
    )
      throw refuse(
        "This payout is unavailable for provider authorization. Check its status.",
      )
    if (
      row.approvedByUserId !== input.actorUserId ||
      !input.session.token ||
      !(await hasFreshPayoutSession(tx, input))
    )
      throw new ConnectedBankingDomainError(
        "FORBIDDEN",
        "The payout approver must sign in again to authorize this transfer.",
      )
    await assertConnectedPayoutFinanceBinding(tx, {
      ...row,
      actorUserId: input.actorUserId,
      now: input.now,
    })

    // The claim survives a caller timeout or crash. A status examination can
    // advance the outcome, but can never reopen authorization in EwaTrade.
    await tx.connectedBankPayout.update({
      where: { id: row.id },
      data: {
        status: "UNKNOWN",
        providerAuthorizationClaimedAt: input.now,
        lastObservedAt: input.now,
      },
      select: { id: true },
    })
    return {
      reference: row.providerReference,
      amountMinor: row.amountMinor,
      bankCode: row.bankCode,
      accountSuffix: row.accountSuffix,
    }
  })
}

export async function claimConnectedPayoutReconciliation(
  db: PrismaClient,
  input: ActorInput & {
    now: Date
    expectedConnection?: { id: string; connectionVersion: number }
  },
) {
  return runInOwnTransaction(db, async (tx) => {
    await lockPayoutActor(tx, input)
    const row = await lockPayout(tx, input)
    if (
      !row.submissionClaimedAt ||
      row.status === "REVERSED_UNPOSTED" ||
      row.status === "BLOCKED"
    )
      return null
    const since = Math.max(
      row.submissionClaimedAt.getTime(),
      row.lastReconciliationAt?.getTime() ?? 0,
      row.providerAuthorizationClaimedAt?.getTime() ?? 0,
    )
    if (input.now.getTime() - since < RECONCILIATION_INTERVAL_MS) return null
    const connection = await tx.bankConnection.findFirst({
      where: {
        tenantId: row.tenantId,
        ...(input.expectedConnection
          ? {
              id: input.expectedConnection.id,
              connectionVersion: input.expectedConnection.connectionVersion,
            }
          : {}),
        provider: row.provider,
        environment: row.environment,
        providerSourceFingerprint: row.sourceFingerprint,
        status: "CONNECTED",
        tenant: activeFinanceTenant(input.actorUserId),
      },
      select: { id: true, connectionVersion: true },
    })
    if (!connection) return { outcome: "SOURCE_UNAVAILABLE" as const }
    await tx.connectedBankPayout.update({
      where: { id: row.id },
      data: { lastReconciliationAt: input.now },
      select: { id: true },
    })
    return {
      outcome: "CLAIMED" as const,
      connection,
      reference: row.providerReference,
      bankCode: row.bankCode,
    }
  })
}

type ProviderObservation = {
  reference: string
  providerReference: string | null
  status:
    | "NOT_FOUND"
    | "PENDING"
    | "AWAITING_PROVIDER_AUTHORIZATION"
    | "SUCCEEDED"
    | "FAILED"
    | "REVERSED"
    | "UNKNOWN"
    | "BLOCKED"
  amountMinor: bigint | null
  feeMinor: bigint | null
}

export async function recordConnectedPayoutOutcome(
  db: PrismaClient,
  input: Scope & { observation: ProviderObservation; observedAt: Date },
) {
  return runInOwnTransaction(db, async (tx) => {
    const [tenant] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "Tenant" WHERE "id"=${input.tenantId} AND "isActive"=true FOR SHARE`
    if (!tenant) return
    const row = await lockPayout(tx, input)
    if (
      !row.submissionClaimedAt ||
      row.status === "BLOCKED" ||
      row.status === "REVERSED_UNPOSTED" ||
      (row.lastObservedAt && row.lastObservedAt > input.observedAt)
    )
      return
    const evidence = input.observation
    const mismatch =
      evidence.reference !== row.providerReference ||
      (evidence.amountMinor != null &&
        evidence.amountMinor !== row.amountMinor) ||
      (row.providerTransferRef != null &&
        evidence.providerReference != null &&
        evidence.providerReference !== row.providerTransferRef)
    const feeInRange =
      evidence.feeMinor !== null &&
      evidence.feeMinor >= 0n &&
      evidence.feeMinor <= MAX_INT64
    const feeOutsideReview =
      evidence.feeMinor !== null &&
      (!feeInRange ||
        row.feeLimitMinor == null ||
        evidence.feeMinor > row.feeLimitMinor)
    const proposed =
      mismatch || evidence.status === "NOT_FOUND"
        ? "UNKNOWN"
        : evidence.status === "SUCCEEDED"
          ? "SUCCEEDED_UNPOSTED"
          : evidence.status === "REVERSED"
            ? "REVERSED_UNPOSTED"
            : evidence.status
    const final = row.status === "SUCCEEDED_UNPOSTED" || row.status === "FAILED"
    const status =
      final && proposed !== "REVERSED_UNPOSTED" ? row.status : proposed
    const exactFinanceFee =
      status === "SUCCEEDED_UNPOSTED" &&
      evidence.status === "SUCCEEDED" &&
      !mismatch &&
      evidence.amountMinor === row.amountMinor &&
      feeInRange &&
      !feeOutsideReview
        ? evidence.feeMinor
        : null
    const financeFeeConflict =
      exactFinanceFee !== null &&
      row.financeConfirmedFeeMinor !== null &&
      row.financeConfirmedFeeMinor !== exactFinanceFee
    await tx.connectedBankPayout.update({
      where: { id: row.id },
      data: {
        status,
        lastObservedAt: input.observedAt,
        providerTransferRef:
          row.providerTransferRef ??
          (!mismatch &&
          /^[A-Za-z0-9_.|:-]{1,128}$/.test(evidence.providerReference ?? "")
            ? evidence.providerReference
            : null),
        providerFeeMinor:
          !mismatch && feeInRange ? evidence.feeMinor : row.providerFeeMinor,
        financeConfirmedFeeMinor:
          row.financeConfirmedFeeMinor ?? exactFinanceFee,
        financeConfirmedFeeAt:
          row.financeConfirmedFeeAt ??
          (exactFinanceFee !== null ? input.observedAt : null),
        settledAt:
          status === "SUCCEEDED_UNPOSTED"
            ? (row.settledAt ?? input.observedAt)
            : row.settledAt,
        reversedAt:
          status === "REVERSED_UNPOSTED" ? input.observedAt : row.reversedAt,
        needsReview:
          row.needsReview ||
          mismatch ||
          feeOutsideReview ||
          financeFeeConflict ||
          (final &&
            proposed !== row.status &&
            proposed !== "REVERSED_UNPOSTED" &&
            proposed !== "UNKNOWN"),
      },
      select: { id: true },
    })
    const result =
      status === "SUCCEEDED_UNPOSTED"
        ? "PAID"
        : status === "REVERSED_UNPOSTED"
          ? "RETURNED"
          : status === "FAILED"
            ? "FAILED"
            : null
    if (result && status !== row.status)
      await recordConnectedPayoutResultActivity(tx, {
        tenantId: input.tenantId,
        payoutId: row.id,
        provider: row.provider,
        result,
        occurredAt: input.observedAt,
      })
  })
}
