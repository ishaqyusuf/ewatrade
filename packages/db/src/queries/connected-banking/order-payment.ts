import { createHash } from "node:crypto"
import { verifyMonnifyWebhookSignature } from "@ewatrade/payments/connected-banking"
import {
  type Prisma,
  type PrismaClient,
} from "../../../generated/prisma/client"
import { openConnectedBankingCredentials } from "../../connected-banking-vault"
import {
  CollectionError,
  openCollectionIntentInTransaction,
} from "../collection-intents"
import {
  effectiveCommercialAmountPaid,
  recordCommercialOrderPaymentInTransaction,
} from "../commercial-payments"
import { lockCommerceFinancialOrder } from "../customer-ledger/commerce-locks"
import { isConnectedBankingCapabilityEnabled } from "../connected-banking-launch-gate"
import { runInOwnTransaction } from "../own-transaction"
import {
  CONNECTED_BANKING_FINANCE_ROLES,
  type ConnectedBankingActor,
  assertConnectedBankingRole,
  lockConnectedBankingActor,
} from "./access"
import { ConnectedBankingDomainError } from "./errors"

const selectAttempt = {
  id: true,
  tenantId: true,
  connectionId: true,
  connectionVersion: true,
  provider: true,
  environment: true,
  providerSourceFingerprint: true,
  status: true,
  kudaPostingReference: true,
  monnifyTransactionReference: true,
  checkoutClaimedAt: true,
  lastCheckClaimedAt: true,
  reviewReason: true,
  orderPaymentId: true,
  connection: { select: { status: true, connectionVersion: true } },
  collectionIntent: {
    select: {
      id: true,
      orderId: true,
      storeId: true,
      amountMinor: true,
      providerReference: true,
      checkoutUrl: true,
      status: true,
      expiresAt: true,
      order: { select: { createdAt: true } },
    },
  },
} as const satisfies Prisma.ConnectedBankingPaymentSelect

type Attempt = Prisma.ConnectedBankingPaymentGetPayload<{
  select: typeof selectAttempt
}>
type ExactAttempt = { storeId: string; attemptId: string }
type AttemptInput = {
  storeId: string
  orderId: string
  connectionId: string
  connectionVersion: number
  operationId: string
  amountMinor: string
  providerReference?: string
}
type ProviderSource = Pick<Attempt, "tenantId" | "provider" | "environment">

export type VerifiedConnectedMonnifyWebhook = Readonly<{
  kind: "monnify_webhook"
  tenantId: string
  connectionId: string
  connectionVersion: number
}>
type MonnifyWebhookCapability = "payment_confirmation" | "payouts"
const verifiedWebhooks = new WeakMap<
  VerifiedConnectedMonnifyWebhook,
  MonnifyWebhookCapability
>()
type CheckAuthority = ConnectedBankingActor | VerifiedConnectedMonnifyWebhook

function requireVerifiedWebhook(
  authority: VerifiedConnectedMonnifyWebhook,
  capability: MonnifyWebhookCapability = "payment_confirmation",
) {
  if (verifiedWebhooks.get(authority) !== capability) throw unavailable()
}

export type ConnectedOrderPaymentEvidence =
  | { status: "CHECKING" | "FAILED" | "EXPIRED" }
  | { status: "REVERSED" }
  | {
      status: "MATCHED" | "AMOUNT_MISMATCH"
      identity: string
      reference?: string | null
      amountMinor: bigint
      paidAt: Date
    }

function unavailable() {
  return new ConnectedBankingDomainError(
    "NOT_FOUND",
    "Connected payment verification is unavailable.",
  )
}

function conflict(message: string) {
  return new ConnectedBankingDomainError("STALE_CONNECTION", message)
}

function paymentEnabled(source: ProviderSource) {
  return isConnectedBankingCapabilityEnabled({
    ...source,
    capability: "payment_confirmation",
  })
}

function requirePaymentEnabled(source: ProviderSource) {
  if (!paymentEnabled(source)) throw unavailable()
}

async function monnifyWebhookSource(
  db: PrismaClient,
  input: { connectionId: string; connectionVersion: number; tenantId?: string },
  capability: MonnifyWebhookCapability,
) {
  const row = await db.bankConnection.findFirst({
    where: {
      id: input.connectionId,
      tenantId: input.tenantId,
      connectionVersion: input.connectionVersion,
      provider: "MONNIFY",
      environment: "LIVE",
      status: "CONNECTED",
      tenant: {
        isActive: true,
        dataClassification: "LIVE",
        qaPurgeStartedAt: null,
      },
    },
    select: { tenantId: true, credentialEnvelope: true, credentialKeyId: true },
  })
  if (
    !row?.credentialEnvelope ||
    !row.credentialKeyId ||
    !isConnectedBankingCapabilityEnabled({
      tenantId: row.tenantId,
      provider: "MONNIFY",
      environment: "LIVE",
      capability,
    })
  )
    return null

  const credentials = openConnectedBankingCredentials(
    row.credentialEnvelope,
    row.credentialKeyId,
    {
      tenantId: row.tenantId,
      provider: "MONNIFY",
      environment: "LIVE",
      connectionId: input.connectionId,
      connectionVersion: input.connectionVersion,
    },
  )
  return credentials.provider === "MONNIFY"
    ? { tenantId: row.tenantId, credentials }
    : null
}

/** The URL identity selects the vault record before the body is interpreted. */
export async function authenticateConnectedMonnifyWebhook(
  db: PrismaClient,
  input: {
    connectionId: string
    connectionVersion: number
    rawBody: Uint8Array
    signature: string
    capability?: MonnifyWebhookCapability
  },
): Promise<VerifiedConnectedMonnifyWebhook | null> {
  const capability = input.capability ?? "payment_confirmation"
  const source = await monnifyWebhookSource(db, input, capability)
  if (
    !source ||
    !verifyMonnifyWebhookSignature(
      input.rawBody,
      input.signature,
      source.credentials.secretKey,
    )
  )
    return null

  const authority = Object.freeze({
    kind: "monnify_webhook" as const,
    tenantId: source.tenantId,
    connectionId: input.connectionId,
    connectionVersion: input.connectionVersion,
  })
  verifiedWebhooks.set(authority, capability)
  return authority
}

export async function readConnectedMonnifyWebhookCredentials(
  db: PrismaClient,
  authority: VerifiedConnectedMonnifyWebhook,
) {
  requireVerifiedWebhook(authority)
  const source = await monnifyWebhookSource(
    db,
    authority,
    "payment_confirmation",
  )
  if (!source) throw unavailable()
  return source.credentials
}

export async function findConnectedMonnifyWebhookAttempt(
  db: PrismaClient,
  authority: VerifiedConnectedMonnifyWebhook,
  references: { paymentReference: string; transactionReference: string },
): Promise<ExactAttempt | null> {
  requireVerifiedWebhook(authority)
  const attempt = await db.connectedBankingPayment.findFirst({
    where: {
      tenantId: authority.tenantId,
      connectionId: authority.connectionId,
      connectionVersion: authority.connectionVersion,
      provider: "MONNIFY",
      environment: "LIVE",
      checkoutClaimedAt: { not: null },
      collectionIntent: { providerReference: references.paymentReference },
      OR: [
        { monnifyTransactionReference: references.transactionReference },
        { monnifyTransactionReference: null },
      ],
    },
    select: { id: true, collectionIntent: { select: { storeId: true } } },
  })
  return attempt
    ? { attemptId: attempt.id, storeId: attempt.collectionIntent.storeId }
    : null
}

/** A signed callback may locate a submitted payout, never decide its outcome. */
export async function findConnectedMonnifyWebhookPayout(
  db: PrismaClient,
  authority: VerifiedConnectedMonnifyWebhook,
  references: { reference: string; transactionReference: string },
) {
  requireVerifiedWebhook(authority, "payouts")
  const payout = await db.connectedBankPayout.findFirst({
    where: {
      tenantId: authority.tenantId,
      connectionId: authority.connectionId,
      connectionVersion: authority.connectionVersion,
      provider: "MONNIFY",
      environment: "LIVE",
      providerReference: references.reference,
      submissionClaimedAt: { not: null },
      connection: {
        connectionVersion: authority.connectionVersion,
        status: "CONNECTED",
      },
      OR: [
        { providerTransferRef: null },
        { providerTransferRef: references.transactionReference },
      ],
    },
    select: { id: true, approvedByUserId: true, status: true },
  })
  if (!payout?.approvedByUserId || payout.status === "BLOCKED") return null
  const member = await db.membership.findFirst({
    where: {
      tenantId: authority.tenantId,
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
  return member
    ? {
        payoutId: payout.id,
        status: payout.status,
        actor: {
          tenantId: authority.tenantId,
          actorUserId: payout.approvedByUserId,
          role: member.role,
        },
      }
    : null
}

export function connectedOrderPaymentView(attempt: Attempt, now = new Date()) {
  const expiresAt = attempt.collectionIntent.expiresAt
  const expired = expiresAt <= now
  const sourceChanged =
    attempt.connection.status !== "CONNECTED" ||
    attempt.connection.connectionVersion !== attempt.connectionVersion
  const status =
    attempt.status !== "CHECKING"
      ? attempt.status
      : sourceChanged
        ? "NEEDS_REVIEW"
        : expired
          ? "EXPIRED"
          : "CHECKING"
  return {
    id: attempt.id,
    orderId: attempt.collectionIntent.orderId,
    connectionId: attempt.connectionId,
    connectionVersion: attempt.connectionVersion,
    provider: attempt.provider,
    environment: attempt.environment,
    expectedMinor: String(attempt.collectionIntent.amountMinor),
    status,
    checkoutUrl:
      status === "CHECKING" && paymentEnabled(attempt)
        ? attempt.collectionIntent.checkoutUrl
        : null,
    expiresAt,
    paymentId: attempt.orderPaymentId,
    reviewReason:
      attempt.status === "CHECKING" && sourceChanged
        ? "CONNECTION_CHANGED"
        : attempt.reviewReason,
  }
}

export async function getConnectedOrderPayment(
  db: PrismaClient,
  actor: ConnectedBankingActor,
  input: { storeId: string; attemptId?: string; orderId?: string },
) {
  assertConnectedBankingRole(actor, CONNECTED_BANKING_FINANCE_ROLES)
  if (!input.attemptId && !input.orderId) throw unavailable()
  return db.connectedBankingPayment.findFirst({
    where: {
      id: input.attemptId,
      tenantId: actor.tenantId,
      collectionIntent: { storeId: input.storeId, orderId: input.orderId },
      connection: {
        tenant: {
          isActive: true,
          qaPurgeStartedAt: null,
          users: {
            some: {
              userId: actor.actorUserId,
              status: "ACTIVE",
              role: { in: [...CONNECTED_BANKING_FINANCE_ROLES] },
            },
          },
        },
      },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: selectAttempt,
  })
}

/** A recovery job uses the saved creator and Store, with current staff authority. */
export async function getConnectedPaymentRecoveryActor(
  db: PrismaClient,
  input: { tenantId: string; attemptId: string },
  now = new Date(),
) {
  const attempt = await db.connectedBankingPayment.findFirst({
    where: {
      id: input.attemptId,
      tenantId: input.tenantId,
      status: "CHECKING",
      collectionIntent: {
        expiresAt: { gt: now },
        status: { in: ["CREATED", "PENDING"] },
      },
      connection: {
        status: "CONNECTED",
        tenant: {
          isActive: true,
          dataClassification: "LIVE",
          qaPurgeStartedAt: null,
        },
      },
      OR: [
        { provider: "KUDA", kudaPostingReference: { not: null } },
        { provider: "MONNIFY", checkoutClaimedAt: { not: null } },
      ],
    },
    select: {
      connectionVersion: true,
      connection: { select: { connectionVersion: true } },
      collectionIntent: { select: { createdByUserId: true, storeId: true } },
    },
  })
  const actorUserId = attempt?.collectionIntent.createdByUserId
  if (
    !attempt ||
    !actorUserId ||
    attempt.connection.connectionVersion !== attempt.connectionVersion
  )
    return null
  const membership = await db.membership.findFirst({
    where: {
      tenantId: input.tenantId,
      userId: actorUserId,
      status: "ACTIVE",
      role: { in: [...CONNECTED_BANKING_FINANCE_ROLES] },
    },
    select: { role: true },
  })
  return membership
    ? {
        actor: { tenantId: input.tenantId, actorUserId, role: membership.role },
        storeId: attempt.collectionIntent.storeId,
      }
    : null
}

async function lockPaymentSource(
  tx: Prisma.TransactionClient,
  actor: CheckAuthority,
  input: { connectionId: string; connectionVersion: number },
) {
  if ("kind" in actor) {
    requireVerifiedWebhook(actor)
    if (
      input.connectionId !== actor.connectionId ||
      input.connectionVersion !== actor.connectionVersion
    )
      throw unavailable()
    const tenant = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Tenant" WHERE id = ${actor.tenantId}
        AND "isActive" = true AND "qaPurgeStartedAt" IS NULL
        AND "dataClassification" = 'LIVE' FOR SHARE`
    if (tenant.length !== 1) throw unavailable()
  } else {
    await lockConnectedBankingActor(tx, actor, CONNECTED_BANKING_FINANCE_ROLES)
    const tenant = await tx.tenant.findUnique({
      where: { id: actor.tenantId },
      select: { dataClassification: true },
    })
    if (tenant?.dataClassification !== "LIVE") throw unavailable()
  }
  await tx.$queryRaw`SELECT id FROM "BankConnection"
    WHERE id = ${input.connectionId} AND "tenantId" = ${actor.tenantId}
    FOR UPDATE`
  const connection = await tx.bankConnection.findFirst({
    where: {
      id: input.connectionId,
      tenantId: actor.tenantId,
      connectionVersion: input.connectionVersion,
      status: "CONNECTED",
    },
    select: {
      tenantId: true,
      provider: true,
      environment: true,
      providerSourceFingerprint: true,
    },
  })
  if (!connection?.providerSourceFingerprint)
    throw conflict(
      "The bank connection changed. Select a current bank account.",
    )
  requirePaymentEnabled(connection)
  return {
    ...connection,
    providerSourceFingerprint: connection.providerSourceFingerprint,
  }
}

function validateAmount(value: string) {
  const amountMinor = Number(value)
  if (
    !/^\d{1,9}$/.test(value) ||
    !Number.isSafeInteger(amountMinor) ||
    amountMinor < 1 ||
    amountMinor > 100_000_000
  )
    throw new ConnectedBankingDomainError(
      "BAD_REQUEST",
      "Choose a valid order payment amount.",
    )
  return amountMinor
}

export async function openConnectedOrderPayment(
  db: PrismaClient,
  actor: ConnectedBankingActor,
  input: AttemptInput,
) {
  const amountMinor = validateAmount(input.amountMinor)
  return runInOwnTransaction(db, async (tx) => {
    const connection = await lockPaymentSource(tx, actor, input)
    const order = await lockCommerceFinancialOrder(tx, {
      tenantId: actor.tenantId,
      orderId: input.orderId,
    })
    if (!order || order.order.storeId !== input.storeId) throw unavailable()

    const reference = input.providerReference?.trim() ?? null
    if (
      connection.provider === "KUDA" &&
      (!reference || !/^[A-Za-z0-9|_:-]{1,100}$/.test(reference))
    )
      throw new ConnectedBankingDomainError(
        "BAD_REQUEST",
        "Enter the exact Kuda posting reference.",
      )
    if (connection.provider === "MONNIFY" && reference)
      throw new ConnectedBankingDomainError(
        "BAD_REQUEST",
        "Monnify creates the reference when checkout starts.",
      )

    const clientIntentId = `connected-bank:${input.operationId}`
    const prior = await tx.collectionIntent.findUnique({
      where: {
        tenantId_clientIntentId: { tenantId: actor.tenantId, clientIntentId },
      },
      select: { connectedBankingPayment: { select: selectAttempt } },
    })
    if (prior) {
      const saved = prior.connectedBankingPayment
      if (
        !saved ||
        saved.connectionId !== input.connectionId ||
        saved.connectionVersion !== input.connectionVersion ||
        saved.collectionIntent.orderId !== input.orderId ||
        saved.collectionIntent.storeId !== input.storeId ||
        saved.collectionIntent.amountMinor !== amountMinor ||
        saved.kudaPostingReference !== reference
      )
        throw conflict(
          "This payment attempt identity was already used with different details.",
        )
      return saved
    }
    const email = order.order.customerEmail?.trim() ?? ""
    if (
      connection.provider === "MONNIFY" &&
      (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    )
      throw new ConnectedBankingDomainError(
        "BAD_REQUEST",
        "Add the customer’s email to the order before starting Monnify checkout.",
      )

    const now = new Date()
    const expiresAt = new Date(
      now.getTime() + (connection.provider === "MONNIFY" ? 45 : 30) * 60_000,
    )
    const result = await openCollectionIntentInTransaction(tx, {
      tenantId: actor.tenantId,
      orderId: order.order.id,
      clientIntentId,
      provider:
        connection.provider === "KUDA" ? "connected_kuda" : "connected_monnify",
      amountMinor,
      currencyCode: "NGN",
      expiresAt,
      now,
      actor: {
        kind: "staff",
        userId: actor.actorUserId,
        storeIds: [input.storeId],
        canAcceptPayment: true,
      },
    }).catch((error: unknown) => {
      if (error instanceof CollectionError)
        throw new ConnectedBankingDomainError(
          error.code === "BAD_REQUEST" || error.code === "FORBIDDEN"
            ? error.code
            : "STALE_CONNECTION",
          error.message,
        )
      throw error
    })
    return tx.connectedBankingPayment.create({
      data: {
        ...connection,
        connectionId: input.connectionId,
        connectionVersion: input.connectionVersion,
        collectionIntentId: result.intent.id,
        kudaPostingReference: reference,
      },
      select: selectAttempt,
    })
  })
}

async function lockAttempt(
  tx: Prisma.TransactionClient,
  actor: CheckAuthority,
  input: ExactAttempt,
) {
  const before = await tx.connectedBankingPayment.findFirst({
    where: {
      id: input.attemptId,
      tenantId: actor.tenantId,
      collectionIntent: { storeId: input.storeId },
    },
    select: selectAttempt,
  })
  if (!before) throw unavailable()
  const source = await lockPaymentSource(tx, actor, before)
  if (
    source.provider !== before.provider ||
    source.environment !== before.environment ||
    source.providerSourceFingerprint !== before.providerSourceFingerprint
  )
    throw conflict("The verified bank account changed.")
  return tx.connectedBankingPayment.findUniqueOrThrow({
    where: { id: before.id },
    select: selectAttempt,
  })
}

export async function claimConnectedCheckout(
  db: PrismaClient,
  actor: ConnectedBankingActor,
  input: ExactAttempt,
) {
  return runInOwnTransaction(db, async (tx) => {
    const attempt = await lockAttempt(tx, actor, input)
    const now = new Date()
    if (
      attempt.provider !== "MONNIFY" ||
      attempt.status !== "CHECKING" ||
      attempt.collectionIntent.status !== "CREATED" ||
      attempt.collectionIntent.expiresAt <= now ||
      attempt.checkoutClaimedAt
    )
      return { attempt, claimed: false as const }

    const customer = await tx.commercialOrder.findFirst({
      where: {
        id: attempt.collectionIntent.orderId,
        tenantId: actor.tenantId,
        storeId: input.storeId,
        status: { notIn: ["DRAFT", "CANCELLED", "REFUNDED"] },
      },
      select: { customerEmail: true, customerName: true },
    })
    const email = customer?.customerEmail?.trim() ?? ""
    if (
      !customer ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    )
      throw conflict(
        "The order customer changed. Review customer details before checkout.",
      )

    const claimed = await tx.connectedBankingPayment.update({
      where: { id: attempt.id },
      data: { checkoutClaimedAt: now },
      select: selectAttempt,
    })
    return {
      attempt: claimed,
      claimed: true as const,
      customerEmail: email,
      customerName: customer.customerName?.trim().slice(0, 128) || null,
    }
  })
}

export async function saveConnectedCheckoutOutcome(
  db: PrismaClient,
  actor: ConnectedBankingActor,
  input: ExactAttempt,
  result: { transactionReference: string; checkoutUrl: string } | null,
) {
  return runInOwnTransaction(db, async (tx) => {
    const attempt = await lockAttempt(tx, actor, input)
    if (
      attempt.provider !== "MONNIFY" ||
      attempt.status !== "CHECKING" ||
      attempt.collectionIntent.status !== "CREATED" ||
      !attempt.checkoutClaimedAt ||
      attempt.monnifyTransactionReference
    )
      return attempt

    if (result)
      await tx.collectionIntent.update({
        where: { id: attempt.collectionIntent.id },
        data: { checkoutUrl: result.checkoutUrl, status: "PENDING" },
      })
    return tx.connectedBankingPayment.update({
      where: { id: attempt.id },
      data: result
        ? {
            monnifyTransactionReference: result.transactionReference,
            reviewReason: null,
          }
        : { reviewReason: "CHECKOUT_UNCONFIRMED" },
      select: selectAttempt,
    })
  })
}

export async function claimConnectedOrderPaymentCheck(
  db: PrismaClient,
  actor: CheckAuthority,
  input: ExactAttempt & { checkingOnly?: boolean },
) {
  return runInOwnTransaction(db, async (tx) => {
    const attempt = await lockAttempt(tx, actor, input)
    const now = new Date()
    const lastCheck = attempt.lastCheckClaimedAt
    const priorReceiptCanReverse =
      !input.checkingOnly &&
      !("kind" in actor) &&
      attempt.status === "VERIFIED" &&
      attempt.provider === "MONNIFY"
    if (
      (attempt.status !== "CHECKING" && !priorReceiptCanReverse) ||
      (input.checkingOnly && attempt.collectionIntent.expiresAt <= now) ||
      (attempt.provider === "MONNIFY" && !attempt.checkoutClaimedAt) ||
      (lastCheck && now.getTime() - lastCheck.getTime() < 30_000)
    )
      return { attempt, claimed: false as const }
    const claimed = await tx.connectedBankingPayment.update({
      where: { id: attempt.id },
      data: { lastCheckClaimedAt: now },
      select: selectAttempt,
    })
    return { attempt: claimed, claimed: true as const, claimedAt: now }
  })
}

function review(
  tx: Prisma.TransactionClient,
  attempt: Attempt,
  reviewReason: string,
  observation?: {
    observedEvidenceKey: string
    observedAmountMinor: bigint
    observedPaidAt: Date
  },
) {
  return tx.connectedBankingPayment.update({
    where: { id: attempt.id },
    data: { status: "NEEDS_REVIEW", reviewReason, ...observation },
    select: selectAttempt,
  })
}

export async function applyConnectedOrderEvidence(
  db: PrismaClient,
  actor: CheckAuthority,
  input: ExactAttempt & {
    claimedAt: Date
    evidence: ConnectedOrderPaymentEvidence
  },
) {
  return runInOwnTransaction(db, async (tx) => {
    const attempt = await lockAttempt(tx, actor, input)
    if (attempt.lastCheckClaimedAt?.getTime() !== input.claimedAt.getTime())
      return attempt
    const { evidence } = input
    if (evidence.status === "REVERSED" && attempt.status === "VERIFIED")
      return review(tx, attempt, "PROVIDER_REVERSAL")
    if (attempt.status !== "CHECKING" || evidence.status === "CHECKING")
      return attempt
    if (evidence.status === "REVERSED")
      return review(tx, attempt, "PROVIDER_REVERSAL")
    if (evidence.status === "FAILED" || evidence.status === "EXPIRED") {
      await tx.collectionIntent.update({
        where: { id: attempt.collectionIntent.id },
        data: { status: evidence.status },
      })
      return tx.connectedBankingPayment.update({
        where: { id: attempt.id },
        data: { status: evidence.status },
        select: selectAttempt,
      })
    }
    if (evidence.status !== "MATCHED" && evidence.status !== "AMOUNT_MISMATCH")
      return attempt

    const expectedIdentity =
      attempt.provider === "KUDA"
        ? attempt.kudaPostingReference
        : attempt.monnifyTransactionReference
    // A durable checkout claim binds the generated reference to this credential
    // version. The server may recover its transaction identity by that reference.
    const recoveredMonnifyReference =
      attempt.provider === "MONNIFY" &&
      !expectedIdentity &&
      attempt.checkoutClaimedAt &&
      evidence.reference === attempt.collectionIntent.providerReference &&
      /^[A-Za-z0-9|_:-]{1,160}$/.test(evidence.identity)
        ? evidence.identity
        : null
    if (
      (evidence.identity !== expectedIdentity && !recoveredMonnifyReference) ||
      evidence.amountMinor <= 0n ||
      evidence.amountMinor > 9_223_372_036_854_775_807n ||
      !Number.isFinite(evidence.paidAt.getTime())
    )
      return review(tx, attempt, "INVALID_PROVIDER_EVIDENCE")

    if (attempt.provider === "KUDA") {
      const references = [evidence.identity]
      if (evidence.reference && evidence.reference !== evidence.identity)
        references.push(evidence.reference)
      const payout = await tx.connectedBankPayout.findFirst({
        where: {
          tenantId: attempt.tenantId,
          provider: "KUDA",
          environment: attempt.environment,
          sourceFingerprint: attempt.providerSourceFingerprint,
          submissionClaimedAt: { not: null },
          OR: [
            { providerReference: { in: references } },
            { providerTransferRef: { in: references } },
          ],
        },
        select: { id: true },
      })
      if (payout) return review(tx, attempt, "PAYOUT_RETURN_REFERENCE")
    }

    // The physical account scopes Kuda posting identities across reconnections.
    // Monnify transaction references identify payments across the provider.
    const evidenceKey = createHash("sha256")
      .update(
        JSON.stringify([
          attempt.provider,
          attempt.environment,
          attempt.provider === "KUDA"
            ? attempt.providerSourceFingerprint
            : null,
          evidence.identity,
        ]),
      )
      .digest("hex")
    const observation = {
      observedEvidenceKey: evidenceKey,
      observedAmountMinor: evidence.amountMinor,
      observedPaidAt: evidence.paidAt,
    }

    const expected = attempt.collectionIntent.amountMinor
    if (
      evidence.status !== "MATCHED" ||
      evidence.amountMinor !== BigInt(expected)
    )
      return review(tx, attempt, "AMOUNT_MISMATCH", observation)
    const now = new Date()
    if (
      evidence.paidAt < attempt.collectionIntent.order.createdAt ||
      evidence.paidAt > now ||
      evidence.paidAt > attempt.collectionIntent.expiresAt
    )
      return review(tx, attempt, "PAYMENT_OUTSIDE_ORDER_WINDOW", observation)

    const order = await lockCommerceFinancialOrder(tx, {
      tenantId: attempt.tenantId,
      orderId: attempt.collectionIntent.orderId,
    })
    if (
      !order ||
      order.order.storeId !== input.storeId ||
      order.order.currencyCode !== "NGN" ||
      ["DRAFT", "CANCELLED", "REFUNDED"].includes(order.order.status)
    )
      return review(tx, attempt, "ORDER_UNAVAILABLE", observation)
    const paymentCount = await tx.commercialOrderPayment.count({
      where: { tenantId: attempt.tenantId, orderId: order.order.id },
    })
    const paid = effectiveCommercialAmountPaid({ ...order.order, paymentCount })
    if (order.order.totalMinor - paid < expected)
      return review(tx, attempt, "OUTSTANDING_BALANCE_CHANGED", observation)

    const competing = await tx.collectionIntent.findFirst({
      where: {
        id: { not: attempt.collectionIntent.id },
        tenantId: attempt.tenantId,
        orderId: order.order.id,
        status: { in: ["CREATED", "PENDING"] },
        expiresAt: { gt: now },
      },
      select: { id: true },
    })
    if (competing)
      return review(tx, attempt, "ANOTHER_PAYMENT_OPEN", observation)

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${evidenceKey}, 0))`
    const previous = await tx.connectedBankingPayment.findUnique({
      where: { evidenceKey },
      select: { id: true },
    })
    if (previous)
      return review(tx, attempt, "REFERENCE_ALREADY_CONSUMED", observation)

    requirePaymentEnabled(attempt)
    const payment = await recordCommercialOrderPaymentInTransaction(
      tx,
      {
        actorUserId: "kind" in actor ? "payment-provider" : actor.actorUserId,
        amountMinor: expected,
        clientPaymentId: `connected-bank:${attempt.id}`,
        method: "bank_transfer",
        orderId: order.order.id,
        reference: attempt.collectionIntent.providerReference,
        tenantId: attempt.tenantId,
        effectiveAt: evidence.paidAt,
      },
      order,
      { collectionSettlementIntentId: attempt.collectionIntent.id },
    )
    await tx.collectionIntent.update({
      where: { id: attempt.collectionIntent.id },
      data: { status: "PAID", paidAt: evidence.paidAt },
    })
    return tx.connectedBankingPayment.update({
      where: { id: attempt.id },
      data: {
        status: "VERIFIED",
        ...(recoveredMonnifyReference
          ? { monnifyTransactionReference: recoveredMonnifyReference }
          : {}),
        ...observation,
        evidenceKey,
        verifiedAmountMinor: expected,
        verifiedAt: now,
        orderPaymentId: payment.id,
        reviewReason: null,
      },
      select: selectAttempt,
    })
  })
}
