import type { PrismaClient } from "@ewatrade/db"
import {
  type ConnectedBankingActor,
  ConnectedBankingDomainError,
  type ConnectedOrderPaymentEvidence,
  type VerifiedConnectedMonnifyWebhook,
  applyConnectedOrderEvidence,
  claimConnectedCheckout,
  claimConnectedOrderPaymentCheck,
  connectedOrderPaymentView,
  findConnectedMonnifyWebhookAttempt,
  getConnectedOrderPayment,
  getConnection,
  openConnectedOrderPayment,
  readConnectedMonnifyWebhookCredentials,
  readCredentialsForProvider,
  saveConnectedCheckoutOutcome,
} from "@ewatrade/db/connected-banking"
import { isConnectedBankingCapabilityEnabled } from "@ewatrade/db/connected-banking-launch-gate"
import {
  KudaBusinessProvider,
  MonnifyProvider,
} from "@ewatrade/payments/connected-banking"

const providerTimeoutMs = 10_000

type AttemptScope = { storeId: string; attemptId: string }
type StartPayment = Parameters<typeof openConnectedOrderPayment>[2]

function unavailable() {
  return new ConnectedBankingDomainError(
    "NOT_FOUND",
    "Connected payment verification is unavailable.",
  )
}

function authorizeProvider(
  actor: ConnectedBankingActor,
  source: { provider: "KUDA" | "MONNIFY"; environment: "TEST" | "LIVE" },
) {
  if (
    !isConnectedBankingCapabilityEnabled({
      tenantId: actor.tenantId,
      provider: source.provider,
      environment: source.environment,
      capability: "payment_confirmation",
    })
  )
    throw unavailable()
}

function checkoutReturnUrl() {
  const dashboard =
    process.env.DASHBOARD_URL ?? process.env.NEXT_PUBLIC_DASHBOARD_URL
  try {
    const origin = new URL(dashboard ?? "")
    if (origin.protocol === "https:" && !origin.username && !origin.password)
      return new URL("/orders", origin.origin).href
  } catch {
    // Missing or malformed dashboard origin.
  }
  throw new ConnectedBankingDomainError(
    "BAD_REQUEST",
    "Monnify checkout requires a configured HTTPS dashboard address.",
  )
}

export function createConnectedOrderPaymentService({
  db,
}: { db: PrismaClient }) {
  async function openProviderCredentials(
    actor: ConnectedBankingActor,
    attempt: {
      provider: "KUDA" | "MONNIFY"
      environment: "TEST" | "LIVE"
      connectionId: string
      connectionVersion: number
    },
  ) {
    authorizeProvider(actor, attempt)
    const opened = await readCredentialsForProvider(db, {
      tenantId: actor.tenantId,
      actorUserId: actor.actorUserId,
      connectionId: attempt.connectionId,
      connectionVersion: attempt.connectionVersion,
    })
    authorizeProvider(actor, attempt)
    if (
      opened.environment !== attempt.environment ||
      opened.credentials.provider !== attempt.provider
    )
      throw unavailable()
    return opened
  }

  async function recheck(
    actor: ConnectedBankingActor | VerifiedConnectedMonnifyWebhook,
    input: AttemptScope & {
      checkingOnly?: boolean
      monnifyTransactionHint?: string
    },
  ) {
    const claim = await claimConnectedOrderPaymentCheck(db, actor, input)
    if (!claim.claimed) return claim.attempt

    const attempt = claim.attempt
    if (
      input.monnifyTransactionHint &&
      attempt.monnifyTransactionReference &&
      input.monnifyTransactionHint !== attempt.monnifyTransactionReference
    )
      return attempt
    const opened =
      "kind" in actor
        ? {
            environment: "LIVE" as const,
            credentials: await readConnectedMonnifyWebhookCredentials(
              db,
              actor,
            ),
          }
        : await openProviderCredentials(actor, attempt)
    const options = {
      environment: opened.environment,
      timeoutMs: providerTimeoutMs,
    }
    let evidence: ConnectedOrderPaymentEvidence = { status: "CHECKING" }
    try {
      if (
        opened.credentials.provider === "KUDA" &&
        attempt.kudaPostingReference
      ) {
        const row = await new KudaBusinessProvider(
          opened.credentials,
          options,
        ).findOrderCredit(attempt.kudaPostingReference)
        if (row)
          evidence = {
            status: "MATCHED",
            identity: row.providerTransactionId,
            reference: row.reference,
            amountMinor: row.amountMinor,
            paidAt: row.occurredAt,
          }
      } else if (opened.credentials.provider === "MONNIFY") {
        const row = await new MonnifyProvider(
          opened.credentials,
          options,
        ).queryOrderCollection({
          paymentReference: attempt.collectionIntent.providerReference,
          transactionReference:
            attempt.monnifyTransactionReference ?? input.monnifyTransactionHint,
        })
        if ("amountMinor" in row) {
          evidence = {
            status: row.status === "PAID" ? "MATCHED" : "AMOUNT_MISMATCH",
            identity: row.transactionReference,
            reference: attempt.collectionIntent.providerReference,
            amountMinor: row.amountMinor,
            paidAt: row.paidAt,
          }
        } else {
          evidence = {
            status: row.status === "PENDING" ? "CHECKING" : row.status,
          }
        }
      }
    } catch {
      // Only confirmed evidence can update the order. Keep unconfirmed reads retryable.
    }

    return applyConnectedOrderEvidence(db, actor, {
      ...input,
      claimedAt: claim.claimedAt,
      evidence,
    })
  }

  return {
    async start(actor: ConnectedBankingActor, input: StartPayment) {
      const source = await getConnection(db, {
        ...actor,
        connectionId: input.connectionId,
      })
      authorizeProvider(actor, source)
      const returnUrl =
        source.provider === "MONNIFY" ? checkoutReturnUrl() : null
      const attempt = await openConnectedOrderPayment(db, actor, input)
      const scope = { storeId: input.storeId, attemptId: attempt.id }
      if (!returnUrl)
        return connectedOrderPaymentView(await recheck(actor, scope))

      const claim = await claimConnectedCheckout(db, actor, scope)
      if (!claim.claimed) return connectedOrderPaymentView(claim.attempt)
      const opened = await openProviderCredentials(actor, claim.attempt)
      if (opened.credentials.provider !== "MONNIFY") throw unavailable()

      const collection = claim.attempt.collectionIntent
      const options = {
        environment: opened.environment,
        timeoutMs: providerTimeoutMs,
      }
      let result: { transactionReference: string; checkoutUrl: string } | null
      try {
        result = await new MonnifyProvider(
          opened.credentials,
          options,
        ).initializeOrderCollection({
          paymentReference: collection.providerReference,
          amountMinor: BigInt(collection.amountMinor),
          customerEmail: claim.customerEmail,
          customerName: claim.customerName,
          redirectUrl: returnUrl,
        })
      } catch {
        // A refused or lost response cannot trigger another initialization.
        result = null
      }
      return connectedOrderPaymentView(
        await saveConnectedCheckoutOutcome(db, actor, scope, result),
      )
    },

    async status(
      actor: ConnectedBankingActor,
      input: { storeId: string; attemptId?: string; orderId?: string },
    ) {
      const attempt = await getConnectedOrderPayment(db, actor, input)
      return attempt ? connectedOrderPaymentView(attempt) : null
    },

    async check(
      actor: ConnectedBankingActor,
      input: AttemptScope & { checkingOnly?: boolean },
    ) {
      return connectedOrderPaymentView(await recheck(actor, input))
    },

    async checkMonnifyWebhook(
      authority: VerifiedConnectedMonnifyWebhook,
      references: { paymentReference: string; transactionReference: string },
    ) {
      const scope = await findConnectedMonnifyWebhookAttempt(
        db,
        authority,
        references,
      )
      if (!scope) return { retry: false }
      const attempt = await recheck(authority, {
        ...scope,
        monnifyTransactionHint: references.transactionReference,
      })
      return { retry: attempt.status === "CHECKING" }
    },
  }
}
