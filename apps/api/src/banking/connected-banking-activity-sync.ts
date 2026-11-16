import type { PrismaClient } from "@ewatrade/db"
import {
  CONNECTED_BANKING_FINANCE_ROLES,
  type ConnectedBankingActor,
  ConnectedBankingDomainError,
  assertConnectedBankingRole,
  claimBankStatementPage,
  completeBankStatementPage,
  findConnectedPayoutsForStatementEvidence,
  postConfirmedConnectedPayoutFee,
  postConfirmedConnectedPayoutFinance,
  postVerifiedConnectedPayoutFinanceCorrections,
  readBankStatementEntries,
  readCredentialsForProvider,
  releaseBankStatementPage,
} from "@ewatrade/db/connected-banking"
import { isConnectedBankingEnabledForTenant } from "@ewatrade/db/connected-banking-launch-gate"
import {
  ConnectedBankingError,
  type ConnectedBankingProviderId,
  type ConnectedBankingTransactionPage,
} from "@ewatrade/payments/connected-banking"
import { CONNECTED_BANKING_ACTIVITY_PAGE_SIZE } from "./connected-banking-activity"
import type { CreateConnectedBankingProvider } from "./connected-banking-service"

const DEFAULT_PROVIDER_TIMEOUT_MS = 10_000
const MAX_STORABLE_AMOUNT = 9_223_372_036_854_775_807n

type StatementScope = {
  connectionId: string
  connectionVersion: number
}

function statementObservations(
  provider: ConnectedBankingProviderId,
  page: ConnectedBankingTransactionPage,
  window: { from: Date; to: Date; cursor: string | null },
) {
  if (
    page.transactions.length > CONNECTED_BANKING_ACTIVITY_PAGE_SIZE ||
    (page.nextCursor !== null &&
      (!page.nextCursor ||
        page.nextCursor.length > 256 ||
        page.nextCursor === window.cursor))
  )
    throw new Error("Invalid provider statement page.")

  return page.transactions.flatMap((row) => {
    const transactionId = row.providerTransactionId.trim()
    if (
      !transactionId ||
      transactionId.length > 256 ||
      row.currencyCode !== "NGN" ||
      (row.direction !== "CREDIT" && row.direction !== "DEBIT") ||
      typeof row.amountMinor !== "bigint" ||
      row.amountMinor <= 0n ||
      row.amountMinor > MAX_STORABLE_AMOUNT ||
      !Number.isFinite(row.occurredAt.getTime())
    )
      throw new Error("Invalid provider statement entry.")
    if (row.occurredAt < window.from || row.occurredAt > window.to) return []
    const reference = row.reference?.trim()
    return [
      {
        providerTransactionId: transactionId,
        providerReference:
          reference && reference.length <= 256 ? reference : null,
        identityStrength:
          provider === "KUDA" && transactionId.startsWith("instrument:")
            ? ("PROVISIONAL" as const)
            : ("STABLE" as const),
        direction: row.direction,
        amountMinor: row.amountMinor,
        currencyCode: row.currencyCode,
        occurredAt: row.occurredAt,
      },
    ]
  })
}

/** Store one page. A manual sync can also complete linked payout accounting. */
export function createConnectedBankingActivitySync(deps: {
  db: PrismaClient
  createProvider: CreateConnectedBankingProvider
  isEnabled?: (tenantId: string) => boolean
  now?: () => Date
  providerTimeoutMs?: number
  respectCooldown?: boolean
}) {
  const isEnabled = deps.isEnabled ?? isConnectedBankingEnabledForTenant
  const now = deps.now ?? (() => new Date())
  const timeoutMs = deps.providerTimeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS

  function authorize(actor: ConnectedBankingActor) {
    if (!isEnabled(actor.tenantId))
      throw new ConnectedBankingDomainError(
        "NOT_FOUND",
        "Connected bank accounts aren’t available yet.",
      )
    assertConnectedBankingRole(actor, CONNECTED_BANKING_FINANCE_ROLES)
  }

  async function reconcileCommittedEvidence(
    scope: StatementScope & { tenantId: string },
    entries: ReturnType<typeof statementObservations>,
  ) {
    const references = entries.flatMap((entry) =>
      entry.identityStrength === "STABLE" && entry.providerReference
        ? [entry.providerReference]
        : [],
    )
    const payoutIds = await findConnectedPayoutsForStatementEvidence(deps.db, {
      ...scope,
      references,
    })
    const batchSize = 3
    for (let offset = 0; offset < payoutIds.length; offset += batchSize) {
      await Promise.allSettled(
        payoutIds.slice(offset, offset + batchSize).map(async (payoutId) => {
          const payout = { tenantId: scope.tenantId, payoutId }
          await postConfirmedConnectedPayoutFinance(deps.db, payout)
          await postConfirmedConnectedPayoutFee(deps.db, payout)
          await postVerifiedConnectedPayoutFinanceCorrections(deps.db, payout)
        }),
      )
    }
  }

  return {
    async syncStatementPage(
      actor: ConnectedBankingActor,
      input: StatementScope,
    ) {
      authorize(actor)
      const scope = { ...input, ...actor }
      const claim = await claimBankStatementPage(deps.db, {
        ...scope,
        now: now(),
        respectCooldown: deps.respectCooldown,
      })
      if (claim.status === "BUSY") return claim

      const lease = { ...scope, leaseId: claim.leaseId }
      let completed = false
      try {
        const opened = await readCredentialsForProvider(deps.db, scope)
        let timer: ReturnType<typeof setTimeout> | undefined
        let result: {
          nextCursor: string | null
          entries: ReturnType<typeof statementObservations>
        }
        try {
          const provider = deps.createProvider(opened.credentials, {
            environment: opened.environment,
            timeoutMs,
          })
          const page = await Promise.race([
            provider.listTransactions({
              from: claim.from,
              to: claim.to,
              cursor: claim.cursor,
              pageSize: CONNECTED_BANKING_ACTIVITY_PAGE_SIZE,
            }),
            new Promise<never>((_, reject) => {
              timer = setTimeout(
                () => reject(new Error("Statement read timed out.")),
                timeoutMs * 2,
              )
            }),
          ])
          result = {
            nextCursor: page.nextCursor,
            entries: statementObservations(opened.provider, page, claim),
          }
        } catch (error) {
          if (
            deps.respectCooldown &&
            error instanceof ConnectedBankingError &&
            error.outcome === "UNAUTHORIZED"
          )
            throw new ConnectedBankingDomainError(
              "FORBIDDEN",
              "The provider refused statement access.",
            )
          return { status: "UNAVAILABLE" as const }
        } finally {
          if (timer) clearTimeout(timer)
        }

        authorize(actor)
        const imported = await completeBankStatementPage(deps.db, {
          ...lease,
          ...result,
          now: now(),
          respectCooldown: deps.respectCooldown,
        })
        completed = true
        if (!deps.respectCooldown) {
          // Statement imports remain durable if Finance retries are needed.
          await reconcileCommittedEvidence(scope, result.entries).catch(
            () => {},
          )
        }
        return imported
      } finally {
        // An unavailable provider keeps the same cursor. A failed release is
        // recovered by lease expiry without overwriting a newer claim.
        if (!completed)
          await releaseBankStatementPage(deps.db, lease).catch(() => {})
      }
    },
    async listStatementEntries(
      actor: ConnectedBankingActor,
      input: StatementScope & { cursor?: string },
      includeFinanceMatching = false,
    ) {
      authorize(actor)
      return readBankStatementEntries(deps.db, {
        ...input,
        ...actor,
        includeFinanceMatching,
      })
    },
  }
}
