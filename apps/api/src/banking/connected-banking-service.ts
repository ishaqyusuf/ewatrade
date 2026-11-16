import type { PrismaClient } from "@ewatrade/db"
import {
  type BankConnectionView,
  CONNECTED_BANKING_FINANCE_ROLES,
  CONNECTED_BANKING_OWNER_ROLES,
  type ConnectedBankingActor,
  ConnectedBankingDomainError,
  type ConnectedBankingOrigin,
  type ConnectedBankingSetupProvider,
  type ConnectedBankingVaultCredentials,
  assertConnectedBankingRole,
  beginConnection,
  clearNotEligible,
  completeVerification,
  disconnectConnection,
  failVerification,
  getConnection,
  getSetupProgress,
  listConnections,
  markNotEligible,
  readCredentialsForProvider,
  recordBalance,
  saveSetupStep,
} from "@ewatrade/db/connected-banking"
import {
  isConnectedBankingCapabilityEnabled,
  isConnectedBankingEnabledForTenant,
} from "@ewatrade/db/connected-banking-launch-gate"
import type {
  ConnectedBankingCredentials,
  ConnectedBankingEnvironment,
  ConnectedBankingProvider,
  ConnectedBankingProviderId,
  ConnectedBankingProviderOptions,
} from "@ewatrade/payments/connected-banking"
import {
  CONNECTED_BANKING_ACTIVITY_PAGE_SIZE,
  nextActivityCursor,
  projectActivityPage,
  readActivityWindow,
} from "./connected-banking-activity"

/**
 * Connected business banking orchestration (KBP-04/05/09, CBP-03/05).
 *
 * Authority: owner-only for connect/replace/disconnect and eligibility; owner
 * or admin for balance refresh, setup checklist and reads. There is no
 * server-side fresh identity (step-up) mechanism in EwaTrade yet, so the
 * "after fresh identity verification" part of KBP-04 remains open.
 *
 * Provider calls never run inside a database transaction: the attempt is
 * persisted first, the provider is called, then the outcome is recorded.
 */

export const BALANCE_COALESCE_MS = 30_000
const DEFAULT_PROVIDER_TIMEOUT_MS = 10_000

export type ConnectedBankingQueries = {
  listConnections: typeof listConnections
  getConnection: typeof getConnection
  getSetupProgress: typeof getSetupProgress
  saveSetupStep: typeof saveSetupStep
  markNotEligible: typeof markNotEligible
  clearNotEligible: typeof clearNotEligible
  beginConnection: typeof beginConnection
  completeVerification: typeof completeVerification
  failVerification: typeof failVerification
  disconnectConnection: typeof disconnectConnection
  recordBalance: typeof recordBalance
  readCredentialsForProvider: typeof readCredentialsForProvider
}

export const connectedBankingQueries: ConnectedBankingQueries = {
  listConnections,
  getConnection,
  getSetupProgress,
  saveSetupStep,
  markNotEligible,
  clearNotEligible,
  beginConnection,
  completeVerification,
  failVerification,
  disconnectConnection,
  recordBalance,
  readCredentialsForProvider,
}

export type CreateConnectedBankingProvider = (
  credentials: ConnectedBankingCredentials,
  options: ConnectedBankingProviderOptions,
) => ConnectedBankingProvider

export type ConnectedBankingServiceDeps = {
  db: PrismaClient
  createProvider: CreateConnectedBankingProvider
  queries?: ConnectedBankingQueries
  isEnabled?: (tenantId: string) => boolean
  now?: () => Date
  providerTimeoutMs?: number
}

export type ConnectedBankingConnectOutcome =
  | { outcome: "CONNECTED"; connection: BankConnectionView }
  | {
      outcome: "FAILED"
      code: string
      message: string
      connectionId: string
    }

const failureMessages: Record<string, string> = {
  FORBIDDEN: "Only the current business owner can verify this bank connection.",
  UNAUTHORIZED:
    "The provider did not accept these credentials. Check them and try again.",
  REJECTED: "The provider could not verify this account.",
  PROVIDER_UNAVAILABLE: "The provider did not respond. Try again shortly.",
  PROVIDER_TIMEOUT: "The provider did not respond in time. Try again shortly.",
  ENVIRONMENT_MISMATCH:
    "These credentials are for a different provider or environment (test or live).",
  SOURCE_MISMATCH:
    "These credentials belong to a different account. Disconnect first to connect another account.",
  SOURCE_ALREADY_CONNECTED:
    "This account is already connected to another EwaTrade business.",
  VAULT_UNAVAILABLE: "Bank connections are not configured on this server yet.",
  SOURCE_OWNERSHIP_UNPROVEN:
    "Kuda could not prove this account belongs to these credentials yet. Make one transaction on the account, then try again.",
  SOURCE_ACCOUNT_MISMATCH:
    "The account number does not match the account these credentials operate.",
  WALLET_NOT_OWNED:
    "This wallet account number does not belong to these Monnify credentials.",
  IP_NOT_ALLOWLISTED:
    "Monnify refused the request from EwaTrade's server address. Add it to your Monnify IP allowlist, then try again.",
}
export const connectedBankingFailureMessage = (code: string) =>
  failureMessages[code] ?? "The bank connection could not be verified."

class ProviderTimeout extends Error {
  constructor() {
    super("Provider timeout")
    this.name = "ConnectedBankingProviderTimeout"
  }
}

async function withTimeout<T>(work: Promise<T>, timeoutMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ProviderTimeout()), timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** Safe, stable code only; provider messages and payloads are discarded. */
export function providerFailureCode(error: unknown) {
  if (error instanceof ProviderTimeout) return "PROVIDER_TIMEOUT"
  if (
    error instanceof Error &&
    error.name === "ConnectedBankingError" &&
    "outcome" in error
  ) {
    const { outcome, code } = error as { outcome: unknown; code?: unknown }
    if (outcome === "UNKNOWN") return "PROVIDER_UNAVAILABLE"
    // Adapter codes are stable and payload-free (e.g. SOURCE_OWNERSHIP_UNPROVEN).
    if (typeof code === "string" && /^[A-Z][A-Z0-9_]{0,63}$/.test(code))
      return code
    if (outcome === "UNAUTHORIZED") return "UNAUTHORIZED"
    if (outcome === "REJECTED") return "REJECTED"
  }
  return "PROVIDER_UNAVAILABLE"
}

const notAvailable = () =>
  new ConnectedBankingDomainError(
    "NOT_FOUND",
    "Connected bank accounts aren’t available yet.",
  )

export type ConnectedBankingService = ReturnType<
  typeof createConnectedBankingService
>

export function createConnectedBankingService(
  deps: ConnectedBankingServiceDeps,
) {
  const queries = deps.queries ?? connectedBankingQueries
  const isEnabled = deps.isEnabled ?? isConnectedBankingEnabledForTenant
  const now = deps.now ?? (() => new Date())
  const timeoutMs = deps.providerTimeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS
  // The adapter bounds each request; this bounds a token exchange plus one read.
  const outerTimeoutMs = timeoutMs * 2
  const inflightRefresh = new Map<string, Promise<boolean>>()
  const activeStatementReads = new Set<string>()

  function authorize(actor: ConnectedBankingActor, roles: readonly string[]) {
    if (!isEnabled(actor.tenantId)) throw notAvailable()
    assertConnectedBankingRole(actor, roles)
  }

  const provider = (
    credentials: ConnectedBankingVaultCredentials,
    environment: ConnectedBankingEnvironment,
  ) =>
    deps.createProvider(credentials as ConnectedBankingCredentials, {
      environment,
      timeoutMs,
    })

  async function activeConnection(
    actor: ConnectedBankingActor,
    connectionId: string,
    connectionVersion?: number,
  ) {
    const current = await queries.getConnection(deps.db, {
      ...actor,
      connectionId,
      now: now(),
    })
    if (current.status !== "CONNECTED")
      throw new ConnectedBankingDomainError(
        "NOT_CONNECTED",
        "This bank connection is not active.",
      )
    if (
      connectionVersion !== undefined &&
      current.connectionVersion !== connectionVersion
    )
      throw new ConnectedBankingDomainError(
        "STALE_CONNECTION",
        "This bank connection changed. Refresh and try again.",
      )
    return current
  }

  async function verifyAttempt(
    actor: ConnectedBankingActor,
    attempt: {
      connectionId: string
      connectionVersion: number
      provider: ConnectedBankingProviderId
      environment: ConnectedBankingEnvironment
    },
    credentials: ConnectedBankingVaultCredentials,
    origin: ConnectedBankingOrigin,
  ): Promise<ConnectedBankingConnectOutcome> {
    const scope = {
      tenantId: actor.tenantId,
      actorUserId: actor.actorUserId,
      connectionId: attempt.connectionId,
      connectionVersion: attempt.connectionVersion,
      origin,
    }
    let identity: Awaited<ReturnType<ConnectedBankingProvider["verifySource"]>>
    try {
      // Outside any transaction; read-only, moves no money.
      identity = await withTimeout(
        provider(credentials, attempt.environment).verifySource(),
        outerTimeoutMs,
      )
    } catch (error) {
      const code = providerFailureCode(error)
      await queries.failVerification(deps.db, { ...scope, code, now: now() })
      return {
        outcome: "FAILED",
        code,
        message: connectedBankingFailureMessage(code),
        connectionId: attempt.connectionId,
      }
    }
    const result = await queries.completeVerification(deps.db, {
      ...scope,
      identity,
      // The account the merchant entered must be the one the provider verified.
      expectedAccountNumber:
        credentials.provider === "MONNIFY"
          ? credentials.walletAccountNumber
          : credentials.mainAccountNumber,
      now: now(),
    })
    if (result.ok)
      return { outcome: "CONNECTED", connection: result.connection }
    return {
      outcome: "FAILED",
      code: result.code,
      message: connectedBankingFailureMessage(result.code),
      connectionId: attempt.connectionId,
    }
  }

  async function establish(
    actor: ConnectedBankingActor,
    input: {
      mode: "connect" | "replace"
      provider: ConnectedBankingProviderId
      environment: ConnectedBankingEnvironment
      credentials: ConnectedBankingVaultCredentials
      connectionId?: string
      origin?: ConnectedBankingOrigin
    },
  ) {
    authorize(actor, CONNECTED_BANKING_OWNER_ROLES)
    const origin = input.origin ?? "dashboard"
    // Short transaction: seal + PENDING_VERIFICATION row + audit.
    const attempt = await queries.beginConnection(deps.db, {
      ...actor,
      mode: input.mode,
      provider: input.provider,
      environment: input.environment,
      credentials: input.credentials,
      connectionId: input.connectionId,
      origin,
      now: now(),
    })
    return verifyAttempt(actor, attempt, input.credentials, origin)
  }

  async function refreshNow(
    actor: ConnectedBankingActor,
    current: BankConnectionView,
  ) {
    const read = async () => {
      let opened: Awaited<ReturnType<typeof readCredentialsForProvider>>
      try {
        opened = await queries.readCredentialsForProvider(deps.db, {
          tenantId: actor.tenantId,
          actorUserId: actor.actorUserId,
          connectionId: current.id,
          connectionVersion: current.connectionVersion,
        })
      } catch (error) {
        if (
          error instanceof ConnectedBankingDomainError &&
          error.code === "VAULT_UNAVAILABLE"
        )
          return { ok: false as const, code: error.code, at: now() }
        throw error
      }
      try {
        const balance = await withTimeout(
          provider(opened.credentials, opened.environment).readBalance(),
          outerTimeoutMs,
        )
        if (
          typeof balance.availableMinor !== "bigint" ||
          balance.currencyCode !== "NGN"
        )
          return { ok: false as const, code: "BALANCE_INVALID", at: now() }
        return {
          ok: true as const,
          availableMinor: balance.availableMinor,
          ledgerMinor: balance.ledgerMinor,
          withdrawableMinor: balance.withdrawableMinor,
          fetchedAt: balance.fetchedAt ?? now(),
        }
      } catch (error) {
        return {
          ok: false as const,
          code: providerFailureCode(error),
          at: now(),
        }
      }
    }
    const result = await read()
    const { recorded } = await queries.recordBalance(deps.db, {
      tenantId: actor.tenantId,
      connectionId: current.id,
      connectionVersion: current.connectionVersion,
      result,
    })
    return result.ok && recorded
  }

  return {
    async listTransactions(
      actor: ConnectedBankingActor,
      input: {
        connectionId: string
        connectionVersion: number
        cursor?: string
      },
    ) {
      authorize(actor, CONNECTED_BANKING_FINANCE_ROLES)
      const scope = {
        tenantId: actor.tenantId,
        connectionId: input.connectionId,
        connectionVersion: input.connectionVersion,
      }
      const window = readActivityWindow(scope, input.cursor, now())
      const opened = await queries.readCredentialsForProvider(deps.db, {
        ...scope,
        actorUserId: actor.actorUserId,
      })
      const key = JSON.stringify([scope.tenantId, scope.connectionId])
      if (activeStatementReads.has(key)) return { status: "BUSY" as const }
      activeStatementReads.add(key)
      const readPage = async () => {
        try {
          const result = await withTimeout(
            provider(opened.credentials, opened.environment).listTransactions({
              from: window.from,
              to: window.to,
              cursor: window.providerCursor,
              pageSize: CONNECTED_BANKING_ACTIVITY_PAGE_SIZE,
            }),
            outerTimeoutMs,
          )
          return {
            transactions: projectActivityPage(
              scope.connectionId,
              window,
              result,
            ),
            providerCursor: result.nextCursor,
          }
        } catch {
          return null
        }
      }
      const page = await readPage().finally(() =>
        activeStatementReads.delete(key),
      )

      // Both before and after the provider call, a fresh scoped read prevents
      // a rotation, disconnect or lost role from returning earlier activity.
      authorize(actor, CONNECTED_BANKING_FINANCE_ROLES)
      await activeConnection(actor, scope.connectionId, scope.connectionVersion)
      if (!page) return { status: "UNAVAILABLE" as const }
      return {
        status: "AVAILABLE" as const,
        transactions: page.transactions,
        nextCursor: nextActivityCursor(scope, window, page.providerCursor),
        fetchedAt: now(),
      }
    },
    async listConnections(
      actor: ConnectedBankingActor,
      input: { includeDisconnected?: boolean } = {},
    ) {
      authorize(actor, CONNECTED_BANKING_FINANCE_ROLES)
      const connections = await queries.listConnections(deps.db, {
        ...actor,
        includeDisconnected: input.includeDisconnected,
        now: now(),
      })
      return connections.map((connection) => ({
        ...connection,
        readiness: {
          ...connection.readiness,
          paymentConfirmation:
            connection.status === "CONNECTED" &&
            isConnectedBankingCapabilityEnabled({
              tenantId: actor.tenantId,
              provider: connection.provider,
              environment: connection.environment,
              capability: "payment_confirmation",
            }),
          payouts:
            connection.status === "CONNECTED" &&
            isConnectedBankingCapabilityEnabled({
              tenantId: actor.tenantId,
              provider: connection.provider,
              environment: connection.environment,
              capability: "payouts",
            }),
          payoutProviderAuthorization:
            connection.status === "CONNECTED" &&
            connection.provider === "MONNIFY" &&
            isConnectedBankingCapabilityEnabled({
              tenantId: actor.tenantId,
              provider: connection.provider,
              environment: connection.environment,
              capability: "payout_provider_authorization",
            }),
        },
      }))
    },
    async setupProgress(actor: ConnectedBankingActor) {
      authorize(actor, CONNECTED_BANKING_FINANCE_ROLES)
      return queries.getSetupProgress(deps.db, actor)
    },
    async saveSetupStep(
      actor: ConnectedBankingActor,
      input: {
        provider: ConnectedBankingSetupProvider
        step: string
        completed: boolean
      },
    ) {
      authorize(actor, CONNECTED_BANKING_FINANCE_ROLES)
      return queries.saveSetupStep(deps.db, { ...actor, ...input })
    },
    async markNotEligible(
      actor: ConnectedBankingActor,
      input: { provider: ConnectedBankingSetupProvider; reason: string },
    ) {
      authorize(actor, CONNECTED_BANKING_OWNER_ROLES)
      return queries.markNotEligible(deps.db, {
        ...actor,
        ...input,
        now: now(),
      })
    },
    async clearNotEligible(
      actor: ConnectedBankingActor,
      input: { provider: ConnectedBankingSetupProvider },
    ) {
      authorize(actor, CONNECTED_BANKING_OWNER_ROLES)
      return queries.clearNotEligible(deps.db, { ...actor, ...input })
    },
    async connect(
      actor: ConnectedBankingActor,
      input: {
        provider: ConnectedBankingProviderId
        environment: ConnectedBankingEnvironment
        credentials: ConnectedBankingVaultCredentials
        origin?: ConnectedBankingOrigin
      },
    ) {
      return establish(actor, { ...input, mode: "connect" })
    },
    async replaceCredentials(
      actor: ConnectedBankingActor,
      input: {
        connectionId: string
        provider: ConnectedBankingProviderId
        environment: ConnectedBankingEnvironment
        credentials: ConnectedBankingVaultCredentials
        origin?: ConnectedBankingOrigin
      },
    ) {
      return establish(actor, { ...input, mode: "replace" })
    },
    async disconnect(
      actor: ConnectedBankingActor,
      input: { connectionId: string; origin?: ConnectedBankingOrigin },
    ) {
      authorize(actor, CONNECTED_BANKING_OWNER_ROLES)
      return queries.disconnectConnection(deps.db, {
        ...actor,
        connectionId: input.connectionId,
        origin: input.origin ?? "dashboard",
        now: now(),
      })
    },
    /**
     * On-demand provider balance. Returns the stored snapshot when the last
     * read or failure is under 30s old, and shares one in-flight read per
     * connection. A provider failure keeps the last verified value (stale)
     * and records a safe error code; a ledger total is never substituted.
     */
    async refreshBalance(
      actor: ConnectedBankingActor,
      input: { connectionId: string },
    ) {
      authorize(actor, CONNECTED_BANKING_FINANCE_ROLES)
      const current = await activeConnection(actor, input.connectionId)
      const lastAttempt = Math.max(
        current.balance.fetchedAt?.getTime() ?? 0,
        current.lastErrorAt?.getTime() ?? 0,
      )
      if (lastAttempt && now().getTime() - lastAttempt < BALANCE_COALESCE_MS)
        return { connection: current, refreshed: false }
      const key = `${actor.tenantId}:${current.id}:${current.connectionVersion}`
      let pending = inflightRefresh.get(key)
      if (!pending) {
        pending = refreshNow(actor, current).finally(() =>
          inflightRefresh.delete(key),
        )
        inflightRefresh.set(key, pending)
      }
      const refreshed = await pending
      authorize(actor, CONNECTED_BANKING_FINANCE_ROLES)
      const connection = await activeConnection(
        actor,
        current.id,
        current.connectionVersion,
      )
      return { connection, refreshed }
    },
  }
}
