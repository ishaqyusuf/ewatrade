import { randomUUID } from "node:crypto"
import { Prisma, type PrismaClient } from "../../../generated/prisma/client"
import {
  type ConnectedBankingVaultCredentials,
  connectedBankingCredentialsSchema,
  connectedBankingSourceFingerprint,
  openConnectedBankingCredentials,
  sealConnectedBankingCredentials,
} from "../../connected-banking-vault"
import { connectedBankingRuntimeEnvironment } from "../connected-banking-launch-gate"
import { runInOwnTransaction } from "../own-transaction"
import {
  CONNECTED_BANKING_FINANCE_ROLES,
  CONNECTED_BANKING_OWNER_ROLES,
  type ConnectedBankingActor,
  assertConnectedBankingRole,
  lockConnectedBankingActor,
  lockConnectedBankingMembership,
} from "./access"
import {
  type ConnectedBankingOrigin,
  recordBankConnectionActivity,
} from "./audit"
import {
  ConnectedBankingDomainError,
  type ConnectedBankingErrorCode,
  connectedBankingRefusal,
} from "./errors"
import { withoutControlCharacters } from "./setup"

export type ConnectedBankingProviderKey = "KUDA" | "MONNIFY"
export type ConnectedBankingEnvironmentKey = "TEST" | "LIVE"
type Tx = Prisma.TransactionClient

/** A provider balance read older than this is shown as stale. */
export const CONNECTED_BANKING_BALANCE_STALE_MS = 15 * 60_000
const ACTIVE_STATUSES = [
  "PENDING_VERIFICATION",
  "CONNECTED",
  "FAILED",
  "PAUSED",
] as const

export const expectedSourceKind = (provider: ConnectedBankingProviderKey) =>
  provider === "KUDA" ? ("MAIN_ACCOUNT" as const) : ("WALLET" as const)
export const connectionActiveSlot = (input: {
  tenantId: string
  provider: ConnectedBankingProviderKey
  environment: ConnectedBankingEnvironmentKey
}) => `${input.tenantId}:${input.provider}:${input.environment}`

/** Public projection: never the envelope, key id or source fingerprint. */
export const bankConnectionViewSelect = {
  id: true,
  provider: true,
  environment: true,
  status: true,
  sourceKind: true,
  connectionVersion: true,
  accountName: true,
  accountNumberSuffix: true,
  bankName: true,
  lastAvailableMinor: true,
  lastLedgerMinor: true,
  lastWithdrawableMinor: true,
  lastBalanceAt: true,
  lastVerifiedAt: true,
  lastErrorCode: true,
  lastErrorAt: true,
  disconnectedAt: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.BankConnectionSelect
type ViewRow = Prisma.BankConnectionGetPayload<{
  select: typeof bankConnectionViewSelect
}>

export type BankConnectionBalanceState = "FRESH" | "STALE" | "UNAVAILABLE"
export type BankConnectionView = ReturnType<typeof projectBankConnection>

/**
 * The provider-reported balance only. A missing provider value stays
 * UNAVAILABLE; it is never replaced by a ledger or manual total.
 */
export function projectBankConnection(row: ViewRow, now = new Date()) {
  const fetchedAt = row.lastBalanceAt
  const state: BankConnectionBalanceState = !fetchedAt
    ? "UNAVAILABLE"
    : row.status !== "CONNECTED" ||
        (row.lastErrorAt && row.lastErrorAt > fetchedAt) ||
        now.getTime() - fetchedAt.getTime() > CONNECTED_BANKING_BALANCE_STALE_MS
      ? "STALE"
      : "FRESH"
  const minor = (value: bigint | null) =>
    value === null ? null : value.toString()
  const connected = row.status === "CONNECTED"
  return {
    id: row.id,
    provider: row.provider,
    environment: row.environment,
    status: row.status,
    sourceKind: row.sourceKind,
    connectionVersion: row.connectionVersion,
    accountName: row.accountName,
    accountNumberSuffix: row.accountNumberSuffix,
    bankName: row.bankName,
    balance: {
      state,
      currencyCode: "NGN" as const,
      availableMinor: minor(row.lastAvailableMinor),
      ledgerMinor: minor(row.lastLedgerMinor),
      withdrawableMinor: minor(row.lastWithdrawableMinor),
      fetchedAt,
    },
    /** These two reads only need an active verified connection. */
    readiness: {
      balance: connected,
      activity: connected,
      paymentConfirmation: false,
      payouts: false,
      payoutProviderAuthorization: false,
    },
    lastVerifiedAt: row.lastVerifiedAt,
    lastErrorCode: row.lastErrorCode,
    lastErrorAt: row.lastErrorAt,
    disconnectedAt: row.disconnectedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

const vaultUnavailable = () =>
  new ConnectedBankingDomainError(
    "VAULT_UNAVAILABLE",
    "Bank connections are not configured on this server yet.",
  )

function isUniqueViolation(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  )
}

async function lockConnection(tx: Tx, tenantId: string, connectionId: string) {
  await tx.$queryRaw`
    SELECT "id" FROM "BankConnection"
    WHERE "id"=${connectionId} AND "tenantId"=${tenantId} FOR UPDATE`
  return tx.bankConnection.findFirst({
    where: { id: connectionId, tenantId },
    select: {
      ...bankConnectionViewSelect,
      activeSourceSlot: true,
      providerSourceFingerprint: true,
      connectedByUserId: true,
    },
  })
}

function activeFinanceMember(actorUserId: string): Prisma.TenantWhereInput {
  return {
    isActive: true,
    qaPurgeStartedAt: null,
    users: {
      some: {
        userId: actorUserId,
        status: "ACTIVE",
        role: { in: [...CONNECTED_BANKING_FINANCE_ROLES] },
      },
    },
  }
}

export async function listConnections(
  db: PrismaClient,
  input: ConnectedBankingActor & { includeDisconnected?: boolean; now?: Date },
) {
  assertConnectedBankingRole(input, CONNECTED_BANKING_FINANCE_ROLES)
  const rows = await db.bankConnection.findMany({
    where: {
      tenantId: input.tenantId,
      environment: connectedBankingRuntimeEnvironment(),
      tenant: activeFinanceMember(input.actorUserId),
      ...(input.includeDisconnected
        ? {}
        : { status: { in: [...ACTIVE_STATUSES] } }),
    },
    select: bankConnectionViewSelect,
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: 20,
  })
  return rows.map((row) => projectBankConnection(row, input.now))
}

export async function getConnection(
  db: PrismaClient,
  input: ConnectedBankingActor & { connectionId: string; now?: Date },
) {
  assertConnectedBankingRole(input, CONNECTED_BANKING_FINANCE_ROLES)
  const row = await db.bankConnection.findFirst({
    where: {
      id: input.connectionId,
      tenantId: input.tenantId,
      tenant: activeFinanceMember(input.actorUserId),
    },
    select: bankConnectionViewSelect,
  })
  if (!row) throw connectedBankingRefusal.notFound()
  return projectBankConnection(row, input.now)
}

export type BeginConnectionResult = {
  connectionId: string
  connectionVersion: number
  provider: ConnectedBankingProviderKey
  environment: ConnectedBankingEnvironmentKey
  sealedCredentials: ReturnType<typeof sealConnectedBankingCredentials>
}

/**
 * Records a PENDING_VERIFICATION attempt in one short transaction. Sealed
 * credentials stay in the caller until the provider verifies the source.
 *
 * - connect: creates the tenant+provider+environment connection, or retries a
 *   PENDING_VERIFICATION/FAILED one on the same row. CONNECTED/PAUSED refuse.
 * - replace: the same row gets connectionVersion + 1 and clears the old
 *   envelope, so stale credentials stop working at once.
 *   The verified source must stay the same (completeVerification enforces it).
 */
export async function beginConnection(
  db: PrismaClient,
  input: ConnectedBankingActor & {
    mode: "connect" | "replace"
    provider: ConnectedBankingProviderKey
    environment: ConnectedBankingEnvironmentKey
    credentials: ConnectedBankingVaultCredentials
    connectionId?: string
    origin?: ConnectedBankingOrigin
    now?: Date
    config?: NodeJS.ProcessEnv
  },
): Promise<BeginConnectionResult> {
  assertConnectedBankingRole(input, CONNECTED_BANKING_OWNER_ROLES)
  if (input.environment !== connectedBankingRuntimeEnvironment(input.config))
    throw new ConnectedBankingDomainError(
      "ENVIRONMENT_MISMATCH",
      "Use bank credentials for this app’s environment.",
    )
  const credentials = connectedBankingCredentialsSchema.safeParse(
    input.credentials,
  )
  if (!credentials.success || credentials.data.provider !== input.provider)
    throw new ConnectedBankingDomainError(
      "BAD_REQUEST",
      "Check the credentials for this provider and try again.",
    )
  const slot = connectionActiveSlot(input)
  const now = input.now ?? new Date()
  try {
    return await runInOwnTransaction(db, async (tx) => {
      await lockConnectedBankingActor(tx, input, CONNECTED_BANKING_OWNER_ROLES)
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "BankConnection" WHERE "activeSlot"=${slot} FOR UPDATE`
      const existing = locked[0]
        ? await tx.bankConnection.findFirst({
            where: { id: locked[0].id, tenantId: input.tenantId },
            select: {
              id: true,
              status: true,
              connectionVersion: true,
              accountNumberSuffix: true,
            },
          })
        : null
      if (input.mode === "replace") {
        if (!existing || existing.id !== input.connectionId)
          throw connectedBankingRefusal.notFound()
      } else if (
        existing &&
        (existing.status === "CONNECTED" || existing.status === "PAUSED")
      )
        throw connectedBankingRefusal.exists()

      const connectionId = existing?.id ?? randomUUID()
      const connectionVersion = (existing?.connectionVersion ?? 0) + 1
      let sealed: ReturnType<typeof sealConnectedBankingCredentials>
      try {
        sealed = sealConnectedBankingCredentials(
          credentials.data,
          {
            tenantId: input.tenantId,
            provider: input.provider,
            environment: input.environment,
            connectionId,
            connectionVersion,
          },
          input.config,
        )
      } catch {
        throw vaultUnavailable()
      }
      const attempt = {
        status: "PENDING_VERIFICATION" as const,
        credentialEnvelope: null,
        credentialKeyId: null,
        connectionVersion,
        lastErrorCode: null,
        lastErrorAt: null,
        connectedByUserId: input.actorUserId,
      }
      if (existing)
        await tx.bankConnection.update({
          where: { id: existing.id },
          data: attempt,
          select: { id: true },
        })
      else
        await tx.bankConnection.create({
          data: {
            ...attempt,
            id: connectionId,
            tenantId: input.tenantId,
            provider: input.provider,
            environment: input.environment,
            sourceKind: expectedSourceKind(input.provider),
            activeSlot: slot,
          },
          select: { id: true },
        })
      await recordBankConnectionActivity(tx, {
        tenantId: input.tenantId,
        actorUserId: input.actorUserId,
        origin: input.origin ?? "dashboard",
        connectionId,
        provider: input.provider,
        environment: input.environment,
        action: input.mode === "replace" ? "replaced" : "started",
        connectionVersion,
        accountNumberSuffix: existing?.accountNumberSuffix ?? null,
        errorCode: null,
        occurredAt: now,
      })
      return {
        connectionId,
        connectionVersion,
        provider: input.provider,
        environment: input.environment,
        sealedCredentials: sealed,
      }
    })
  } catch (error) {
    // A concurrent connect claimed the same tenant+provider+environment slot.
    if (isUniqueViolation(error)) throw connectedBankingRefusal.exists()
    throw error
  }
}

export type VerifiedSourceIdentity = {
  provider: ConnectedBankingProviderKey
  environment: ConnectedBankingEnvironmentKey
  sourceKind: "MAIN_ACCOUNT" | "WALLET"
  accountName: string
  accountNumber: string
  accountNumberSuffix: string
  bankName: string
  providerSourceId: string
}

export type VerificationOutcome =
  | { ok: true; connection: BankConnectionView }
  | { ok: false; code: ConnectedBankingErrorCode | string }

const bounded = (value: string, max: number) =>
  withoutControlCharacters(value).trim().slice(0, max) || null

/**
 * Stores the credentials and verified identity for the exact attempt
 * (tenant, id, version) in the same transaction.
 * Refusals (environment/provider mismatch, wrong source, source bound to
 * another business) mark the attempt FAILED and drop its credentials.
 */
export async function completeVerification(
  db: PrismaClient,
  input: {
    tenantId: string
    actorUserId: string
    connectionId: string
    connectionVersion: number
    identity: VerifiedSourceIdentity
    sealedCredentials: BeginConnectionResult["sealedCredentials"]
    /** The account/wallet number the merchant entered; must match the provider. */
    expectedAccountNumber: string | null
    origin?: ConnectedBankingOrigin
    now?: Date
    config?: NodeJS.ProcessEnv
  },
): Promise<VerificationOutcome> {
  const now = input.now ?? new Date()
  let refusal = null as ConnectedBankingErrorCode | null
  try {
    const connection = await runInOwnTransaction(db, async (tx) => {
      const role = await lockConnectedBankingMembership(tx, input)
      const row = await lockConnection(tx, input.tenantId, input.connectionId)
      if (
        !row ||
        row.connectionVersion !== input.connectionVersion ||
        row.status !== "PENDING_VERIFICATION" ||
        row.connectedByUserId !== input.actorUserId
      )
        throw connectedBankingRefusal.stale()
      if (role !== "OWNER") {
        refusal = "FORBIDDEN"
        return null
      }
      const identity = input.identity
      if (
        identity.provider !== row.provider ||
        identity.environment !== row.environment
      ) {
        refusal = "ENVIRONMENT_MISMATCH"
        return null
      }
      const digits = (value: string) => value.replace(/\D/g, "")
      if (
        identity.sourceKind !== expectedSourceKind(row.provider) ||
        (input.expectedAccountNumber !== null &&
          digits(identity.accountNumber) !==
            digits(input.expectedAccountNumber))
      ) {
        refusal = "SOURCE_MISMATCH"
        return null
      }
      let fingerprint: string
      try {
        fingerprint = connectedBankingSourceFingerprint(
          {
            provider: row.provider,
            environment: row.environment,
            providerSourceId: identity.providerSourceId,
          },
          input.config,
        )
      } catch {
        refusal = "VAULT_UNAVAILABLE"
        return null
      }
      // A replacement must keep the source the business already verified.
      if (
        row.providerSourceFingerprint &&
        row.activeSourceSlot &&
        row.providerSourceFingerprint !== fingerprint
      ) {
        refusal = "SOURCE_MISMATCH"
        return null
      }
      const holder = await tx.bankConnection.findFirst({
        where: { activeSourceSlot: fingerprint, id: { not: row.id } },
        select: { id: true },
      })
      if (holder) {
        refusal = "SOURCE_ALREADY_CONNECTED"
        return null
      }
      const suffix = identity.accountNumberSuffix.replace(/\D/g, "").slice(-4)
      const updated = await tx.bankConnection.update({
        where: { id: row.id },
        data: {
          status: "CONNECTED",
          credentialEnvelope: input.sealedCredentials.envelope,
          credentialKeyId: input.sealedCredentials.keyId,
          accountName: bounded(identity.accountName, 160),
          accountNumberSuffix: suffix || null,
          bankName: bounded(identity.bankName, 120),
          providerSourceFingerprint: fingerprint,
          activeSourceSlot: fingerprint,
          lastVerifiedAt: now,
          lastErrorCode: null,
          lastErrorAt: null,
        },
        select: bankConnectionViewSelect,
      })
      await recordBankConnectionActivity(tx, {
        tenantId: input.tenantId,
        actorUserId: input.actorUserId,
        origin: input.origin ?? "dashboard",
        connectionId: row.id,
        provider: row.provider,
        environment: row.environment,
        action: "connected",
        connectionVersion: row.connectionVersion,
        accountNumberSuffix: updated.accountNumberSuffix,
        errorCode: null,
        occurredAt: now,
      })
      return projectBankConnection(updated, now)
    })
    if (connection) return { ok: true, connection }
  } catch (error) {
    // Lost the race for the source slot to another business.
    if (!isUniqueViolation(error)) throw error
    refusal = "SOURCE_ALREADY_CONNECTED"
  }
  const code: ConnectedBankingErrorCode = refusal ?? "STALE_CONNECTION"
  await failVerification(db, { ...input, code, now })
  return { ok: false, code }
}

/** Marks the exact attempt FAILED with a safe code and drops its credentials. */
export async function failVerification(
  db: PrismaClient,
  input: {
    tenantId: string
    actorUserId: string
    connectionId: string
    connectionVersion: number
    code: string
    origin?: ConnectedBankingOrigin
    now?: Date
  },
) {
  const code = /^[A-Z][A-Z0-9_]{0,63}$/.test(input.code)
    ? input.code
    : "VERIFICATION_FAILED"
  const now = input.now ?? new Date()
  return runInOwnTransaction(db, async (tx) => {
    const role = await lockConnectedBankingMembership(tx, input)
    // The audit feed requires an active business. Cleanup must still clear the
    // envelope if the business was deactivated while verification was running.
    const auditAvailable =
      role !== undefined ||
      (
        await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Tenant"
        WHERE "id"=${input.tenantId} AND "isActive"=true FOR SHARE`
      ).length > 0
    const row = await lockConnection(tx, input.tenantId, input.connectionId)
    if (
      !row ||
      row.connectionVersion !== input.connectionVersion ||
      row.status !== "PENDING_VERIFICATION" ||
      row.connectedByUserId !== input.actorUserId
    )
      return { recorded: false as const }
    await tx.bankConnection.update({
      where: { id: row.id },
      data: {
        status: "FAILED",
        credentialEnvelope: null,
        credentialKeyId: null,
        lastErrorCode: code,
        lastErrorAt: now,
      },
      select: { id: true },
    })
    if (auditAvailable) {
      await recordBankConnectionActivity(tx, {
        tenantId: input.tenantId,
        actorUserId: role ? input.actorUserId : null,
        origin: role ? (input.origin ?? "dashboard") : "system",
        connectionId: row.id,
        provider: row.provider,
        environment: row.environment,
        action: "verification_failed",
        connectionVersion: row.connectionVersion,
        accountNumberSuffix: row.accountNumberSuffix,
        errorCode: code,
        occurredAt: now,
      })
    }
    return { recorded: true as const, code }
  })
}

/** Stop further provider use. Resuming verifies the source under a new version. */
export async function pauseConnection(
  db: PrismaClient,
  input: ConnectedBankingActor & {
    connectionId: string
    connectionVersion: number
    origin?: ConnectedBankingOrigin
    now?: Date
  },
) {
  const now = input.now ?? new Date()
  return runInOwnTransaction(db, async (tx) => {
    await lockConnectedBankingActor(tx, input, CONNECTED_BANKING_OWNER_ROLES)
    const row = await lockConnection(tx, input.tenantId, input.connectionId)
    if (!row) throw connectedBankingRefusal.notFound()
    if (row.connectionVersion !== input.connectionVersion)
      throw connectedBankingRefusal.stale()
    if (row.status === "PAUSED") return projectBankConnection(row, now)
    if (row.status !== "CONNECTED") throw connectedBankingRefusal.notConnected()

    const updated = await tx.bankConnection.update({
      where: { id: row.id },
      data: { status: "PAUSED" },
      select: bankConnectionViewSelect,
    })
    await recordBankConnectionActivity(tx, {
      tenantId: input.tenantId,
      actorUserId: input.actorUserId,
      origin: input.origin ?? "dashboard",
      connectionId: row.id,
      provider: row.provider,
      environment: row.environment,
      action: "paused",
      connectionVersion: row.connectionVersion,
      accountNumberSuffix: row.accountNumberSuffix,
      errorCode: null,
      occurredAt: now,
    })
    return projectBankConnection(updated, now)
  })
}

/**
 * Drops the credentials, releases both slots and invalidates in-flight
 * attempts. The row and its audit history stay; Finance records are untouched.
 */
export async function disconnectConnection(
  db: PrismaClient,
  input: ConnectedBankingActor & {
    connectionId: string
    origin?: ConnectedBankingOrigin
    now?: Date
  },
) {
  assertConnectedBankingRole(input, CONNECTED_BANKING_OWNER_ROLES)
  const now = input.now ?? new Date()
  return runInOwnTransaction(db, async (tx) => {
    await lockConnectedBankingActor(tx, input, CONNECTED_BANKING_OWNER_ROLES)
    const row = await lockConnection(tx, input.tenantId, input.connectionId)
    if (!row) throw connectedBankingRefusal.notFound()
    if (row.status === "DISCONNECTED") return projectBankConnection(row, now)
    const connectionVersion = row.connectionVersion + 1
    const updated = await tx.bankConnection.update({
      where: { id: row.id },
      data: {
        status: "DISCONNECTED",
        credentialEnvelope: null,
        credentialKeyId: null,
        activeSlot: null,
        activeSourceSlot: null,
        connectionVersion,
        disconnectedAt: now,
        disconnectedByUserId: input.actorUserId,
      },
      select: bankConnectionViewSelect,
    })
    await recordBankConnectionActivity(tx, {
      tenantId: input.tenantId,
      actorUserId: input.actorUserId,
      origin: input.origin ?? "dashboard",
      connectionId: row.id,
      provider: row.provider,
      environment: row.environment,
      action: "disconnected",
      connectionVersion,
      accountNumberSuffix: row.accountNumberSuffix,
      errorCode: null,
      occurredAt: now,
    })
    return projectBankConnection(updated, now)
  })
}

/**
 * Stores a provider balance read, or a safe error code that leaves the last
 * verified balance in place (shown stale). Applies only to the exact
 * CONNECTED version that was read, so a replaced/disconnected source is never
 * overwritten by a late result.
 */
export async function recordBalance(
  db: PrismaClient,
  input: {
    tenantId: string
    connectionId: string
    connectionVersion: number
    result:
      | {
          ok: true
          availableMinor: bigint
          ledgerMinor: bigint | null
          withdrawableMinor: bigint | null
          fetchedAt: Date
        }
      | { ok: false; code: string; at: Date }
  },
) {
  const result = input.result
  const occurredAt = result.ok ? result.fetchedAt : result.at
  const updated = await db.bankConnection.updateMany({
    where: {
      id: input.connectionId,
      tenantId: input.tenantId,
      connectionVersion: input.connectionVersion,
      status: "CONNECTED",
      AND: [
        {
          OR: [
            { lastBalanceAt: null },
            // Prefer a verified snapshot if both outcomes have the same time.
            {
              lastBalanceAt: result.ok
                ? { lte: occurredAt }
                : { lt: occurredAt },
            },
          ],
        },
        { OR: [{ lastErrorAt: null }, { lastErrorAt: { lte: occurredAt } }] },
      ],
    },
    data: result.ok
      ? {
          lastAvailableMinor: result.availableMinor,
          lastLedgerMinor: result.ledgerMinor,
          lastWithdrawableMinor: result.withdrawableMinor,
          lastBalanceAt: result.fetchedAt,
          lastErrorCode: null,
          lastErrorAt: null,
        }
      : {
          lastErrorCode: /^[A-Z][A-Z0-9_]{0,63}$/.test(result.code)
            ? result.code
            : "BALANCE_UNAVAILABLE",
          lastErrorAt: result.at,
        },
  })
  return { recorded: updated.count === 1 }
}

/**
 * Narrow read path: opens credentials for one provider call. Requires the
 * tenant-scoped row, fresh membership, a live envelope, CONNECTED status and
 * the exact version. Never return the result to a client or log it.
 */
export async function readCredentialsForProvider(
  db: PrismaClient,
  input: {
    tenantId: string
    actorUserId: string
    connectionId: string
    connectionVersion: number
    config?: NodeJS.ProcessEnv
  },
) {
  const row = await db.bankConnection.findFirst({
    where: {
      id: input.connectionId,
      tenantId: input.tenantId,
      tenant: activeFinanceMember(input.actorUserId),
    },
    select: {
      id: true,
      tenantId: true,
      provider: true,
      environment: true,
      status: true,
      connectionVersion: true,
      credentialEnvelope: true,
      credentialKeyId: true,
    },
  })
  if (!row) throw connectedBankingRefusal.notFound()
  if (
    row.status !== "CONNECTED" ||
    !row.credentialEnvelope ||
    !row.credentialKeyId
  )
    throw connectedBankingRefusal.notConnected()
  if (row.connectionVersion !== input.connectionVersion)
    throw connectedBankingRefusal.stale()
  if (row.environment !== connectedBankingRuntimeEnvironment(input.config))
    throw new ConnectedBankingDomainError(
      "ENVIRONMENT_MISMATCH",
      "This bank connection belongs to a different environment.",
    )
  let credentials: ConnectedBankingVaultCredentials
  try {
    credentials = openConnectedBankingCredentials(
      row.credentialEnvelope,
      row.credentialKeyId,
      {
        tenantId: row.tenantId,
        provider: row.provider,
        environment: row.environment,
        connectionId: row.id,
        connectionVersion: row.connectionVersion,
      },
      input.config,
    )
  } catch {
    throw new ConnectedBankingDomainError(
      "VAULT_UNAVAILABLE",
      "The saved bank credentials are unavailable. Replace them to continue.",
    )
  }
  return {
    credentials,
    provider: row.provider,
    environment: row.environment,
    connectionVersion: row.connectionVersion,
  }
}
