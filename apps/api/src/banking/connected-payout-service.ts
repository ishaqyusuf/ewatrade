import { isAccountPrivacyAccessBlocked } from "@ewatrade/db/account-privacy-access"
import {
  CONNECTED_BANKING_FINANCE_ROLES,
  type ConnectedBankingActor,
  type ConnectedPayoutFinanceRequest,
  ConnectedBankingDomainError,
  assertConnectedBankingRole,
  getConnection,
  postConfirmedConnectedPayoutFee,
  postConfirmedConnectedPayoutFinance,
  postVerifiedConnectedPayoutFinanceCorrections,
  readAssistantPayoutDraft,
  readCredentialsForProvider,
} from "@ewatrade/db/connected-banking"
import {
  isConnectedBankingCapabilityEnabled,
  isConnectedBankingEnabledForTenant,
} from "@ewatrade/db/connected-banking-launch-gate"
import {
  type ConnectedPayoutReviewRequest,
  approveConnectedPayout,
  claimConnectedPayoutDispatch,
  claimConnectedPayoutProviderAuthorization,
  claimConnectedPayoutReconciliation,
  getConnectedPayout,
  listConnectedPayouts,
  prepareConnectedPayout,
  recordConnectedPayoutOutcome,
  replayConnectedPayoutReview,
} from "@ewatrade/db/connected-bank-payouts"
import type { PrismaClient } from "@ewatrade/db"
import {
  ConnectedBankingError,
  MonnifyProvider,
  type ConnectedBankingProvider,
  type ConnectedBankingProviderId,
  type ConnectedBankingEnvironment,
} from "@ewatrade/payments/connected-banking"
import type { CreateConnectedBankingProvider } from "./connected-banking-service"
import { createConnectedBankingActivitySync } from "./connected-banking-activity-sync"

const PROVIDER_REQUEST_TIMEOUT_MS = 7_000
const MAX_INT64 = 9_223_372_036_854_775_807n

type Source = { connectionId: string; connectionVersion: number }
type ProviderScope = Source & {
  tenantId: string
  provider: ConnectedBankingProviderId
  environment: ConnectedBankingEnvironment
}
type ReviewInput = Source & {
  clientIntentId: string
  bankCode: string
  accountNumber: string
  amountMinor: string
  narration?: string
  finance?: ConnectedPayoutFinanceRequest
}
type FreshSession = { id: string; token: string }

/** Server-owned fee authority. No provider payout is available by default. */
export type ConnectedPayoutExecutionPolicy = {
  isApprovedForExecution(scope: ProviderScope): boolean
  quoteFeeLimit(
    input: ProviderScope & {
      bankCode: string
      amountMinor: bigint
    },
  ): Promise<{ maximumMinor: bigint; expiresAt: Date } | null>
}

export type ConnectedPayoutService = ReturnType<
  typeof createConnectedPayoutService
>

function invalid(message: string) {
  return new ConnectedBankingDomainError("BAD_REQUEST", message)
}

function unavailable() {
  return invalid("Bank payout information is unavailable. Try again shortly.")
}

function safeText(value: string, max: number) {
  return value
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
}

export function createConnectedPayoutService(deps: {
  db: PrismaClient
  createProvider: CreateConnectedBankingProvider
  executionPolicy?: ConnectedPayoutExecutionPolicy
  now?: () => Date
  providerTimeoutMs?: number
  retryUnauthorizedRead?: boolean
}) {
  const { db, executionPolicy } = deps
  const now = deps.now ?? (() => new Date())

  function authorize(actor: ConnectedBankingActor) {
    if (!isConnectedBankingEnabledForTenant(actor.tenantId))
      throw new ConnectedBankingDomainError(
        "NOT_FOUND",
        "Connected bank accounts aren’t available yet.",
      )
    assertConnectedBankingRole(actor, CONNECTED_BANKING_FINANCE_ROLES)
  }

  async function saveOutcome(
    input: Parameters<typeof recordConnectedPayoutOutcome>[1],
    financeSync?: { actor: ConnectedBankingActor; source: Source },
  ) {
    await recordConnectedPayoutOutcome(db, input)
    if (
      input.observation.status !== "SUCCEEDED" &&
      input.observation.status !== "REVERSED"
    )
      return
    const scope = { tenantId: input.tenantId, payoutId: input.payoutId }
    try {
      const posting = await postConfirmedConnectedPayoutFinance(db, scope)
      const fee = await postConfirmedConnectedPayoutFee(db, scope)
      const reversal =
        input.observation.status === "REVERSED"
          ? await postVerifiedConnectedPayoutFinanceCorrections(db, scope)
          : null
      if (
        financeSync &&
        (posting.status === "REVIEW" ||
          (fee.status === "REVIEW" &&
            (input.observation.feeMinor ?? 0n) > 0n) ||
          reversal?.principal.status === "BLOCKED" ||
          reversal?.fee?.status === "BLOCKED")
      ) {
        const saved = await getConnectedPayout(db, {
          ...financeSync.actor,
          payoutId: input.payoutId,
        })
        if (
          !saved.needsReview &&
          (saved.status === "SUCCEEDED_UNPOSTED" ||
            saved.status === "REVERSED_UNPOSTED")
        )
          await createConnectedBankingActivitySync({
            db,
            createProvider: deps.createProvider,
            now,
            providerTimeoutMs: 4_000,
          }).syncStatementPage(financeSync.actor, financeSync.source)
      }
    } catch {
      // The provider result is already durable. A later statement import can
      // recover posting from exact evidence without resubmitting the payout.
    }
  }

  function executionAllowed(scope: ProviderScope) {
    return (
      isConnectedBankingCapabilityEnabled({
        tenantId: scope.tenantId,
        provider: scope.provider,
        environment: scope.environment,
        capability: "payouts",
      }) && executionPolicy?.isApprovedForExecution(scope) === true
    )
  }

  function providerAuthorizationAllowed(scope: ProviderScope) {
    return (
      scope.provider === "MONNIFY" &&
      executionAllowed(scope) &&
      isConnectedBankingCapabilityEnabled({
        tenantId: scope.tenantId,
        provider: scope.provider,
        environment: scope.environment,
        capability: "payout_provider_authorization",
      })
    )
  }

  async function providerFor(actor: ConnectedBankingActor, source: Source) {
    const opened = await readCredentialsForProvider(db, {
      tenantId: actor.tenantId,
      actorUserId: actor.actorUserId,
      connectionId: source.connectionId,
      connectionVersion: source.connectionVersion,
    })
    return deps.createProvider(opened.credentials, {
      environment: opened.environment,
      timeoutMs: deps.providerTimeoutMs ?? PROVIDER_REQUEST_TIMEOUT_MS,
      retryUnauthorizedRead: deps.retryUnauthorizedRead,
    })
  }

  async function readBalance(provider: ConnectedBankingProvider) {
    try {
      const balance = await provider.readBalance()
      if (balance.currencyCode !== "NGN") throw unavailable()
      const amountMinor =
        balance.withdrawableMinor != null &&
        balance.withdrawableMinor < balance.availableMinor
          ? balance.withdrawableMinor
          : balance.availableMinor
      return { amountMinor, fetchedAt: balance.fetchedAt }
    } catch {
      throw unavailable()
    }
  }

  function approvalUnavailable() {
    return invalid(
      "Payout execution is unavailable until this account and its fees are approved.",
    )
  }

  async function quoteFee(
    scope: ProviderScope,
    bankCode: string,
    amountMinor: bigint,
  ) {
    if (!executionAllowed(scope) || !executionPolicy) return null
    const quote = await executionPolicy.quoteFeeLimit({
      ...scope,
      bankCode,
      amountMinor,
    })
    if (!quote || !executionAllowed(scope)) return null
    if (
      quote.maximumMinor < 0n ||
      quote.maximumMinor > MAX_INT64 - amountMinor ||
      !Number.isFinite(quote.expiresAt.getTime()) ||
      quote.expiresAt <= now()
    )
      throw approvalUnavailable()
    return quote
  }

  async function requireCurrentQuote(
    scope: ProviderScope,
    payout: {
      bankCode: string
      amountMinor: string
      feeLimitMinor: string | null
    },
  ) {
    const quote = await quoteFee(
      scope,
      payout.bankCode,
      BigInt(payout.amountMinor),
    )
    if (
      !quote ||
      payout.feeLimitMinor == null ||
      quote.maximumMinor > BigInt(payout.feeLimitMinor)
    )
      throw invalid(
        "The payout fee changed or is unavailable. Request a new review.",
      )
    return quote.expiresAt
  }

  async function payoutFor(
    actor: ConnectedBankingActor,
    payoutId: string,
    connectionId?: string,
  ) {
    authorize(actor)
    return getConnectedPayout(db, { ...actor, payoutId, connectionId }, now())
  }

  return {
    async listBanks(actor: ConnectedBankingActor, input: Source) {
      authorize(actor)
      const provider = await providerFor(actor, input)
      let bankList: Awaited<ReturnType<ConnectedBankingProvider["listBanks"]>>
      try {
        bankList = await provider.listBanks()
      } catch {
        throw unavailable()
      }
      // Recheck authority and version before returning results of the read.
      authorize(actor)
      // Reuse the connection read without opening credentials a second time.
      // The existing read applies the same owner/admin and active membership scope.
      const current = await getConnection(db, {
        ...actor,
        connectionId: input.connectionId,
      })
      if (
        current.connectionVersion !== input.connectionVersion ||
        current.status !== "CONNECTED"
      )
        throw new ConnectedBankingDomainError(
          "STALE_CONNECTION",
          "This bank connection changed.",
        )
      return bankList.slice(0, 500).map((bank) => ({
        code: bank.code,
        name: safeText(bank.name, 160),
      }))
    },

    async prepare(
      actor: ConnectedBankingActor,
      input: ReviewInput,
      assistantDraft?: { draftId: string; storeId: string },
    ) {
      authorize(actor)
      if (
        !/^[A-Za-z0-9_-]{8,128}$/.test(input.clientIntentId) ||
        !/^\d{1,12}$/.test(input.bankCode) ||
        !/^\d{10}$/.test(input.accountNumber) ||
        !/^[1-9]\d{0,18}$/.test(input.amountMinor)
      )
        throw invalid(
          "Enter a supported bank, its 10-digit account and a valid amount in kobo.",
        )
      const amountMinor = BigInt(input.amountMinor)
      if (amountMinor > MAX_INT64) throw invalid("The amount is too large.")
      const narration = safeText(input.narration ?? "", 80) || "EwaTrade payout"
      const draft = assistantDraft
        ? await readAssistantPayoutDraft(
            db,
            { ...actor, storeId: assistantDraft.storeId },
            assistantDraft.draftId,
          )
        : null
      const request: ConnectedPayoutReviewRequest = {
        ...input,
        ...actor,
        amountMinor,
        narration,
        clientIntentId: draft?.clientIntentId ?? input.clientIntentId,
        assistantDraft,
      }
      const existing = await replayConnectedPayoutReview(db, request, now())
      if (existing) return existing
      const provider = await providerFor(actor, input)
      const scope = {
        tenantId: actor.tenantId,
        provider: provider.provider,
        environment: provider.environment,
        connectionId: input.connectionId,
        connectionVersion: input.connectionVersion,
      }
      const readRecipient = async () => {
        try {
          return await Promise.all([
            provider.listBanks(),
            provider.nameEnquiry({
              bankCode: input.bankCode,
              accountNumber: input.accountNumber,
            }),
          ])
        } catch {
          throw unavailable()
        }
      }
      const [banks, recipient] = await readRecipient()
      const bank = banks.find(({ code }) => code === input.bankCode)
      const bankName = bank ? safeText(bank.name, 160) : ""
      const accountName = safeText(recipient.accountName, 160)
      if (
        !bankName ||
        !accountName ||
        recipient.bankCode !== input.bankCode ||
        recipient.accountNumber !== input.accountNumber
      )
        throw invalid(
          "The bank could not verify these exact recipient details.",
        )
      const quote = await quoteFee(scope, input.bankCode, amountMinor)
      const balance = await readBalance(provider)
      authorize(actor)
      return prepareConnectedPayout(db, {
        ...request,
        bankName,
        accountName,
        lookupReference: recipient.lookupReference,
        feeLimitMinor: quote?.maximumMinor ?? null,
        quoteExpiresAt: quote?.expiresAt ?? null,
        balance,
        now: now(),
      })
    },

    async get(
      actor: ConnectedBankingActor,
      input: { payoutId: string; connectionId?: string },
    ) {
      return payoutFor(actor, input.payoutId, input.connectionId)
    },

    async list(actor: ConnectedBankingActor, input: { connectionId: string }) {
      authorize(actor)
      return listConnectedPayouts(db, { ...input, ...actor }, now())
    },

    async approve(
      actor: ConnectedBankingActor,
      input: { payoutId: string; reviewDigest: string },
      session: FreshSession,
    ) {
      const payout = await payoutFor(actor, input.payoutId)
      if (payout.reviewDigest !== input.reviewDigest)
        throw invalid("This payout review changed. Open the current details.")
      if (payout.status !== "REVIEWED") return payout
      const scope = {
        tenantId: actor.tenantId,
        provider: payout.provider,
        environment: payout.environment,
        connectionId: payout.connectionId,
        connectionVersion: payout.connectionVersion,
      }
      if (
        !executionAllowed(scope) ||
        payout.feeLimitMinor == null ||
        payout.expired
      )
        throw approvalUnavailable()
      if (await isAccountPrivacyAccessBlocked(db, actor.actorUserId))
        throw new ConnectedBankingDomainError(
          "FORBIDDEN",
          "Account verification is unavailable during account deletion.",
        )
      const balance = await readBalance(await providerFor(actor, payout))
      const quoteExpiresAt = await requireCurrentQuote(scope, payout)
      if (!executionAllowed(scope)) throw approvalUnavailable()
      return approveConnectedPayout(db, {
        ...input,
        ...actor,
        connectionId: payout.connectionId,
        connectionVersion: payout.connectionVersion,
        session,
        balance,
        quoteExpiresAt,
        now: now(),
      })
    },

    /** Internal runner only. Approval persists the claimable intent before dispatch. */
    async dispatch(actor: ConnectedBankingActor, input: { payoutId: string }) {
      const payout = await payoutFor(actor, input.payoutId)
      if (payout.status !== "APPROVED") return payout
      const scope = {
        tenantId: actor.tenantId,
        provider: payout.provider,
        environment: payout.environment,
        connectionId: payout.connectionId,
        connectionVersion: payout.connectionVersion,
      }
      if (!executionAllowed(scope) || payout.feeLimitMinor == null)
        throw approvalUnavailable()
      if (await isAccountPrivacyAccessBlocked(db, actor.actorUserId))
        throw new ConnectedBankingDomainError(
          "FORBIDDEN",
          "Account verification is unavailable during account deletion.",
        )
      const provider = await providerFor(actor, payout)
      const balance = await readBalance(provider)
      const quoteExpiresAt = await requireCurrentQuote(scope, payout)
      if (!executionAllowed(scope)) throw approvalUnavailable()
      const claim = await claimConnectedPayoutDispatch(db, {
        ...input,
        ...actor,
        connectionId: payout.connectionId,
        connectionVersion: payout.connectionVersion,
        balance,
        quoteExpiresAt,
        now: now(),
      })
      if (!claim) return payoutFor(actor, input.payoutId)
      // Claim committed. If the process fails or receives an ambiguous reply,
      // the reference stays reserved for reconciliation with zero resend path.
      const dispatchAt = now()
      const stopped =
        !executionAllowed(scope) ||
        quoteExpiresAt <= dispatchAt ||
        !payout.dispatchDeadline ||
        payout.dispatchDeadline <= dispatchAt
      const observation = await (async () => {
        if (!stopped) {
          try {
            return await provider.submitTransfer(claim)
          } catch (error) {
            return {
              reference: claim.reference,
              providerReference: null,
              status:
                error instanceof ConnectedBankingError &&
                error.outcome === "REJECTED"
                  ? ("FAILED" as const)
                  : ("UNKNOWN" as const),
              amountMinor: null,
              feeMinor: null,
            }
          }
        }
        return {
          reference: claim.reference,
          providerReference: null,
          status: "BLOCKED" as const,
          amountMinor: null,
          feeMinor: null,
        }
      })()
      await saveOutcome({
        tenantId: actor.tenantId,
        payoutId: payout.id,
        observation,
        observedAt: now(),
      })
      return payoutFor(actor, input.payoutId)
    },

    async authorizeProvider(
      actor: ConnectedBankingActor,
      input: {
        payoutId: string
        reviewDigest: string
        authorizationCode: string
      },
      session: FreshSession,
    ) {
      if (!/^\d{6}$/.test(input.authorizationCode))
        throw invalid("Enter the six-digit code from Monnify.")
      const payout = await payoutFor(actor, input.payoutId)
      const scope = {
        tenantId: actor.tenantId,
        provider: payout.provider,
        environment: payout.environment,
        connectionId: payout.connectionId,
        connectionVersion: payout.connectionVersion,
      }
      if (
        !providerAuthorizationAllowed(scope) ||
        !payout.canAuthorizeProvider ||
        input.reviewDigest !== payout.reviewDigest
      )
        throw invalid(
          "This payout is unavailable for provider authorization. Check its status.",
        )
      if (await isAccountPrivacyAccessBlocked(db, actor.actorUserId))
        throw new ConnectedBankingDomainError(
          "FORBIDDEN",
          "Account verification is unavailable during account deletion.",
        )
      const provider = await providerFor(actor, scope)
      if (!(provider instanceof MonnifyProvider)) throw approvalUnavailable()
      const observedAt = now()
      const existing = await (async () => {
        try {
          return await provider.queryTransfer(payout.providerReference)
        } catch {
          throw unavailable()
        }
      })()
      if (existing.status !== "AWAITING_PROVIDER_AUTHORIZATION") {
        await saveOutcome(
          {
            tenantId: actor.tenantId,
            payoutId: payout.id,
            observation: existing,
            observedAt,
          },
          payout.hasFinanceIntent ? { actor, source: scope } : undefined,
        )
        return payoutFor(actor, payout.id)
      }
      const amountMinor = BigInt(payout.amountMinor)
      if (
        existing.providerStatus !== "PENDING_AUTHORIZATION" ||
        existing.reference !== payout.providerReference ||
        existing.amountMinor !== amountMinor
      )
        throw invalid(
          "Monnify did not confirm authorization for these payout details.",
        )
      const quoteExpiresAt = await requireCurrentQuote(scope, payout)
      if (!providerAuthorizationAllowed(scope)) throw approvalUnavailable()
      const claim = await claimConnectedPayoutProviderAuthorization(db, {
        ...actor,
        payoutId: payout.id,
        connectionId: payout.connectionId,
        connectionVersion: payout.connectionVersion,
        reviewDigest: payout.reviewDigest,
        providerReference: existing.reference,
        providerTransferRef: existing.providerReference,
        amountMinor,
        providerFeeMinor: existing.feeMinor,
        session,
        observedAt,
        quoteExpiresAt,
        now: now(),
      })

      // Every refusal or lost response after the claim is reconciled by the
      // original provider reference. The OTP stays with this request alone.
      const observation = await (async () => {
        if (providerAuthorizationAllowed(scope) && quoteExpiresAt > now()) {
          try {
            return await provider.authorizeTransfer({
              ...claim,
              authorizationCode: input.authorizationCode,
            })
          } catch {
            // The provider may have accepted before the reply was lost.
          }
        }
        return {
          reference: claim.reference,
          providerReference: null,
          status: "UNKNOWN" as const,
          amountMinor: null,
          feeMinor: null,
        }
      })()
      await saveOutcome(
        {
          tenantId: actor.tenantId,
          payoutId: payout.id,
          observation,
          observedAt: now(),
        },
        payout.hasFinanceIntent ? { actor, source: scope } : undefined,
      )
      return payoutFor(actor, payout.id)
    },

    async reconcile(
      actor: ConnectedBankingActor,
      input: {
        payoutId: string
        expectedConnection?: { id: string; connectionVersion: number }
      },
    ) {
      const payout = await payoutFor(actor, input.payoutId)
      const observedAt = now()
      const claim = await claimConnectedPayoutReconciliation(db, {
        ...input,
        ...actor,
        now: observedAt,
      })
      if (!claim) return { payout, reconciliation: "NOT_DUE" as const }
      if (claim.outcome === "SOURCE_UNAVAILABLE")
        return { payout, reconciliation: "SOURCE_UNAVAILABLE" as const }
      const observation = await (async () => {
        try {
          const provider = await providerFor(actor, {
            connectionId: claim.connection.id,
            connectionVersion: claim.connection.connectionVersion,
          })
          return await provider.queryTransfer(claim.reference, {
            bankCode: claim.bankCode,
          })
        } catch (error) {
          if (error instanceof ConnectedBankingDomainError) return null
          return {
            reference: claim.reference,
            providerReference: null,
            status: "UNKNOWN" as const,
            amountMinor: null,
            feeMinor: null,
          }
        }
      })()
      if (!observation)
        return {
          payout: await payoutFor(actor, input.payoutId),
          reconciliation: "SOURCE_UNAVAILABLE" as const,
        }
      await saveOutcome(
        {
          tenantId: actor.tenantId,
          payoutId: payout.id,
          observation,
          observedAt,
        },
        payout.hasFinanceIntent && !input.expectedConnection
          ? {
              actor,
              source: {
                connectionId: claim.connection.id,
                connectionVersion: claim.connection.connectionVersion,
              },
            }
          : undefined,
      )
      return {
        payout: await payoutFor(actor, input.payoutId),
        reconciliation:
          observation.status === "UNKNOWN" || observation.status === "NOT_FOUND"
            ? ("UNCONFIRMED" as const)
            : ("OBSERVED" as const),
      }
    },
  }
}
