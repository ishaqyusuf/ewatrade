import { z } from "zod"
import type { Prisma, PrismaClient } from "../../../generated/prisma/client"
import { connectedPayoutRequestFingerprint } from "../../connected-banking-vault"
import { lockFinanceBook } from "../finance/access"
import { recordFinanceMoneyMovementInTransaction } from "../finance/money"
import { reviewFinanceMoneySources } from "../finance/money-source-review"
import {
  FinanceError,
  financeAmount,
  financePayloadHash,
} from "../finance/rules"
import { runInOwnTransaction } from "../own-transaction"
import {
  CONNECTED_BANKING_FINANCE_ROLES,
  lockConnectedBankingActor,
} from "./access"
import { ConnectedBankingDomainError } from "./errors"
import {
  type ConnectedFinanceSource,
  assertConnectedFinanceAccess,
  connectedFinanceEnvironmentMatches,
  connectedFinanceTenantScope,
  financeAccountMatchesBankSource,
  readConnectedFinanceSourceLink,
} from "./finance-source-link"
import { bankStatementObservationFingerprint } from "./statement-activity"

type Tx = Prisma.TransactionClient
const identifier = z.string().min(1).max(128)
const reviewBase = {
  bookId: identifier,
  accountId: identifier,
  description: z.string().trim().min(1).max(500),
}
const savedBase = {
  ...reviewBase,
  sourceLinkId: identifier,
  sourceLinkRevision: z.number().int().positive(),
}

export const connectedPayoutFinanceRequestSchema = z.discriminatedUnion(
  "kind",
  [
    z
      .object({
        ...reviewBase,
        kind: z.literal("TRANSFER"),
        destinationAccountId: identifier,
      })
      .strict(),
    z.object({ ...reviewBase, kind: z.literal("OWNER_WITHDRAWAL") }).strict(),
  ],
)
export type ConnectedPayoutFinanceRequest = z.infer<
  typeof connectedPayoutFinanceRequestSchema
>

const financeInstructionSchema = z.discriminatedUnion("kind", [
  z
    .object({
      ...savedBase,
      kind: z.literal("TRANSFER"),
      destinationAccountId: identifier,
      recipientDigest: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .strict(),
  z.object({ ...savedBase, kind: z.literal("OWNER_WITHDRAWAL") }).strict(),
])

export function requireConnectedPayoutFinanceInstruction(value: unknown) {
  if (value == null) return null
  const parsed = financeInstructionSchema.safeParse(value)
  if (!parsed.success)
    throw new ConnectedBankingDomainError(
      "BAD_REQUEST",
      "The saved Finance payout instructions are unavailable.",
    )
  return parsed.data
}

const bankName = (value: string | null) =>
  value?.trim().toLowerCase().replace(/\s+/g, " ") || null

function recipientDigest(name: string, accountNumber: string) {
  return connectedPayoutRequestFingerprint([
    "finance-transfer-recipient:v1",
    name,
    accountNumber,
  ])
}

async function readDestination(tx: Tx, bookId: string, accountId: string) {
  await tx.$queryRaw`SELECT "id" FROM "FinanceAccount" WHERE "bookId"=${bookId} AND "id"=${accountId} FOR SHARE`
  return tx.financeAccount.findFirst({
    where: {
      id: accountId,
      bookId,
      archivedAt: null,
      kind: "ASSET",
      purpose: "BANK",
    },
    select: { bankName: true, bankAccountNumber: true },
  })
}

async function activeSourceLink(tx: Tx, source: ConnectedFinanceSource) {
  const link = await readConnectedFinanceSourceLink(tx, source)
  if (
    !link?.bankAccountId ||
    !link.bankAccount ||
    link.book.currencyCode !== "NGN"
  )
    return null

  // Re-read under the account lease in case receiving details or archive state
  // changed after the link was originally established.
  const account = await readDestination(tx, link.bookId, link.bankAccountId)
  if (
    !account ||
    !financeAccountMatchesBankSource(source, account, link.connection.bankName)
  )
    return null
  return link
}

export async function assertUnlinkedPayoutSource(
  tx: Tx,
  source: ConnectedFinanceSource,
) {
  const link = await readConnectedFinanceSourceLink(tx, source)
  if (link?.bankAccountId)
    throw new ConnectedBankingDomainError(
      "SOURCE_MISMATCH",
      "Start this payout from the linked Finance account in Move money.",
    )
}

export async function assertConnectedPayoutFinanceBinding(
  tx: Tx,
  input: ConnectedFinanceSource & {
    financeInstruction: unknown
    actorUserId: string
    amountMinor: bigint
    now: Date
  },
) {
  const instruction = requireConnectedPayoutFinanceInstruction(
    input.financeInstruction,
  )
  if (!instruction) return assertUnlinkedPayoutSource(tx, input)
  const book = await lockFinanceBook(tx, {
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    bookId: instruction.bookId,
  })
  const link = await activeSourceLink(tx, input)
  if (
    !link ||
    link.id !== instruction.sourceLinkId ||
    link.revision !== instruction.sourceLinkRevision ||
    link.bankAccountId !== instruction.accountId ||
    link.bookId !== book.id ||
    !connectedFinanceEnvironmentMatches(input.environment)
  )
    throw new ConnectedBankingDomainError(
      "SOURCE_MISMATCH",
      "The linked Finance account changed. Review this payout again.",
    )

  await reviewFinanceMoneySources(
    tx,
    {
      ...instruction,
      tenantId: input.tenantId,
      actorUserId: input.actorUserId,
      amountMinor: input.amountMinor.toString(),
      effectiveAt: input.now,
    },
    book,
  )
  if (instruction.kind === "TRANSFER") {
    const destination = await readDestination(
      tx,
      book.id,
      instruction.destinationAccountId,
    )
    const name = bankName(destination?.bankName ?? null)
    const number = destination?.bankAccountNumber?.trim()
    if (
      !name ||
      !number ||
      recipientDigest(name, number) !== instruction.recipientDigest
    )
      throw new ConnectedBankingDomainError(
        "SOURCE_MISMATCH",
        "The Finance destination bank details changed. Review this payout again.",
      )
  }
  return link
}

/** Called only after the current payout actor and source are locked. The Book
 * lock must be acquired before the connection lock, matching Finance linking. */
export async function bindConnectedPayoutFinanceInstruction(
  tx: Tx,
  input: ConnectedFinanceSource & {
    actorUserId: string
    request: ConnectedPayoutFinanceRequest
    receivedBankName: string
    receivedAccountNumber: string
    amountMinor: bigint
    now: Date
  },
) {
  const request = connectedPayoutFinanceRequestSchema.safeParse(input.request)
  if (
    !request.success ||
    !connectedFinanceEnvironmentMatches(input.environment)
  )
    throw new ConnectedBankingDomainError(
      "BAD_REQUEST",
      "Choose a supported connected Finance payout.",
    )
  const draft = request.data
  const amountMinor = input.amountMinor.toString()
  financeAmount(amountMinor)
  const book = await lockFinanceBook(tx, {
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    bookId: draft.bookId,
  })
  const link = await activeSourceLink(tx, input)
  if (
    !link ||
    link.bookId !== book.id ||
    link.bankAccountId !== draft.accountId
  )
    throw new ConnectedBankingDomainError(
      "SOURCE_MISMATCH",
      "Choose the Finance account linked to this connected bank.",
    )
  await reviewFinanceMoneySources(
    tx,
    {
      ...draft,
      tenantId: input.tenantId,
      actorUserId: input.actorUserId,
      amountMinor,
      effectiveAt: input.now,
    },
    book,
  )
  const base = {
    ...draft,
    sourceLinkId: link.id,
    sourceLinkRevision: link.revision,
  }
  if (draft.kind === "OWNER_WITHDRAWAL") return { ...base, kind: draft.kind }

  const recipient = await readDestination(
    tx,
    book.id,
    draft.destinationAccountId,
  )
  const recipientBank = bankName(recipient?.bankName ?? null)
  const recipientNumber = recipient?.bankAccountNumber?.trim()
  if (
    !recipientBank ||
    !recipientNumber ||
    recipientBank !== bankName(input.receivedBankName) ||
    recipientNumber !== input.receivedAccountNumber
  )
    throw new ConnectedBankingDomainError(
      "SOURCE_MISMATCH",
      "The verified recipient must match the Finance destination bank and account number.",
    )
  return {
    ...base,
    kind: draft.kind,
    destinationAccountId: draft.destinationAccountId,
    recipientDigest: recipientDigest(recipientBank, recipientNumber),
  }
}

type PayoutScope = { tenantId: string; payoutId: string }
const posted = { status: "POSTED" as const }
const alreadyPosted = { status: "ALREADY_POSTED" as const }
const review = { status: "REVIEW" as const }

function readPayout(tx: Tx, scope: PayoutScope) {
  return tx.connectedBankPayout.findFirst({
    where: { id: scope.payoutId, tenantId: scope.tenantId },
    select: {
      id: true,
      tenantId: true,
      approvedByUserId: true,
      approvedAt: true,
      status: true,
      settledAt: true,
      needsReview: true,
      amountMinor: true,
      currencyCode: true,
      providerReference: true,
      providerTransferRef: true,
      provider: true,
      environment: true,
      sourceFingerprint: true,
      financeInstruction: true,
      financeConfirmedFeeMinor: true,
      financeConfirmedFeeAt: true,
      financePosting: { select: { id: true } },
    },
  })
}

type Payout = NonNullable<Awaited<ReturnType<typeof readPayout>>>

async function exactPrincipalDebit(tx: Tx, payout: Payout, now: Date) {
  if (!payout.approvedAt) return null
  const references = [
    payout.providerReference,
    ...(payout.providerTransferRef ? [payout.providerTransferRef] : []),
  ]
  const fingerprints = [
    ...new Set(
      references.map((reference) =>
        bankStatementObservationFingerprint(payout, "reference", reference),
      ),
    ),
  ]
  const where = {
    tenantId: payout.tenantId,
    sourceFingerprint: payout.sourceFingerprint,
    providerReferenceFingerprint: { in: fingerprints },
    identityStrength: "STABLE",
    direction: "DEBIT",
    currencyCode: "NGN",
    amountMinor: payout.amountMinor,
    evidenceConflictAt: null,
    occurredAt: { gte: payout.approvedAt, lte: now },
  } satisfies Prisma.BankStatementEntryWhereInput
  const select = { id: true, occurredAt: true, observedAt: true } as const
  const matches = await tx.bankStatementEntry.findMany({
    where,
    select,
    take: 2,
  })
  const first = matches[0]
  if (matches.length !== 1 || !first) return null
  await tx.$queryRaw`SELECT "id" FROM "BankStatementEntry" WHERE "tenantId"=${payout.tenantId} AND "id"=${first.id} FOR UPDATE`
  const lockedMatches = await tx.bankStatementEntry.findMany({
    where,
    select,
    take: 2,
  })
  const current = lockedMatches[0]
  if (lockedMatches.length !== 1 || current?.id !== first.id) return null
  const used = await tx.connectedPayoutFinancePosting.findFirst({
    where: {
      tenantId: payout.tenantId,
      OR: [
        { principalStatementEntryId: current.id },
        { feeStatementEntryId: current.id },
      ],
    },
    select: { id: true },
  })
  return used ? null : { ...current, references }
}

/** Provider observations never create a Finance command on their own. Only an
 * app-origin payout with a saved canonical instruction and exact saved debit
 * evidence can reach the existing Move Money command. */
export async function postConfirmedConnectedPayoutFinance(
  db: PrismaClient,
  scope: PayoutScope,
) {
  try {
    return await runInOwnTransaction(db, async (tx) => {
      const original = await readPayout(tx, scope)
      if (!original?.approvedByUserId || !original.financeInstruction)
        return review
      const originalInstruction = financeInstructionSchema.safeParse(
        original.financeInstruction,
      )
      if (!originalInstruction.success) return review
      const actorUserId = original.approvedByUserId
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
      if (
        !(await tx.tenant.findFirst({
          where: {
            id: scope.tenantId,
            ...connectedFinanceTenantScope(actorUserId),
          },
          select: { id: true },
        }))
      )
        return review
      const book = await lockFinanceBook(tx, {
        ...actor,
        bookId: originalInstruction.data.bookId,
      })
      await tx.$queryRaw`SELECT "id" FROM "ConnectedBankPayout" WHERE "tenantId"=${scope.tenantId} AND "id"=${scope.payoutId} FOR UPDATE`
      const payout = await readPayout(tx, scope)
      if (!payout || payout.approvedByUserId !== actorUserId) return review
      if (payout.financePosting) return alreadyPosted
      if (
        !payout.settledAt ||
        payout.needsReview ||
        payout.currencyCode !== "NGN" ||
        book.currencyCode !== "NGN" ||
        !connectedFinanceEnvironmentMatches(payout.environment) ||
        (payout.status !== "SUCCEEDED_UNPOSTED" &&
          payout.status !== "REVERSED_UNPOSTED") ||
        financePayloadHash(payout.financeInstruction) !==
          financePayloadHash(original.financeInstruction)
      )
        return review

      const instruction = originalInstruction.data
      const link = await activeSourceLink(tx, payout)
      if (
        !link ||
        link.id !== instruction.sourceLinkId ||
        link.revision !== instruction.sourceLinkRevision ||
        link.bankAccountId !== instruction.accountId ||
        link.bookId !== book.id
      )
        return review

      if (instruction.kind === "TRANSFER") {
        const destination = await readDestination(
          tx,
          book.id,
          instruction.destinationAccountId,
        )
        const name = bankName(destination?.bankName ?? null)
        const number = destination?.bankAccountNumber?.trim()
        if (
          !name ||
          !number ||
          recipientDigest(name, number) !== instruction.recipientDigest
        )
          return review
      }

      const debit = await exactPrincipalDebit(tx, payout, new Date())
      if (!debit) return review
      const alreadyMatched = await tx.financeBankStatementLine.findFirst({
        where: {
          bookId: book.id,
          accountId: instruction.accountId,
          externalId: { in: debit.references },
          activeMatchId: { not: null },
        },
        select: { id: true },
      })
      if (alreadyMatched) return review

      const clientCommandId = `connected-payout:${payout.id}`
      const command = {
        ...actor,
        bookId: book.id,
        clientCommandId,
        accountId: instruction.accountId,
        amountMinor: payout.amountMinor.toString(),
        description: instruction.description,
        effectiveAt: debit.occurredAt,
      }
      await recordFinanceMoneyMovementInTransaction(
        tx,
        instruction.kind === "TRANSFER"
          ? {
              ...command,
              kind: "TRANSFER",
              destinationAccountId: instruction.destinationAccountId,
            }
          : { ...command, kind: "OWNER_WITHDRAWAL" },
        { connectedPayoutId: payout.id },
      )
      const journal = await tx.financeJournalEntry.findUnique({
        where: {
          bookId_sourceKind_sourceId: {
            bookId: book.id,
            sourceKind: instruction.kind,
            sourceId: clientCommandId,
          },
        },
        select: {
          id: true,
          lines: {
            select: { accountId: true, debitMinor: true, creditMinor: true },
          },
        },
      })
      const principal = journal?.lines.find(
        (line) =>
          line.debitMinor === payout.amountMinor && line.creditMinor === 0n,
      )
      if (
        !journal ||
        !principal ||
        journal.lines.length !== 2 ||
        !journal.lines.some(
          (line) =>
            line.accountId === instruction.accountId &&
            line.creditMinor === payout.amountMinor &&
            line.debitMinor === 0n,
        )
      )
        throw new FinanceError(
          "CONFLICT",
          "The connected payout's Finance receipt could not be established.",
        )

      await tx.connectedPayoutFinancePosting.create({
        data: {
          tenantId: scope.tenantId,
          payoutId: payout.id,
          sourceLinkId: link.id,
          sourceLinkRevision: link.revision,
          bookId: book.id,
          bankAccountId: instruction.accountId,
          principalAccountId: principal.accountId,
          principalJournalId: journal.id,
          principalStatementEntryId: debit.id,
          amountMinor: payout.amountMinor,
          feeMinor: payout.financeConfirmedFeeMinor === 0n ? 0n : null,
          feeEvidenceObservedAt:
            payout.financeConfirmedFeeMinor === 0n
              ? payout.financeConfirmedFeeAt
              : null,
          effectiveAt: debit.occurredAt,
          evidenceObservedAt: debit.observedAt,
          reviewedDigest: financePayloadHash({
            instruction,
            debitId: debit.id,
            amountMinor: payout.amountMinor,
            occurredAt: debit.occurredAt,
          }),
          actorUserId,
        },
        select: { id: true },
      })
      return posted
    })
  } catch (error) {
    // Domain refusals preserve the provider outcome for Finance review. An
    // infrastructure failure remains retryable by the caller's ordinary path.
    if (
      error instanceof ConnectedBankingDomainError ||
      error instanceof FinanceError
    )
      return review
    throw error
  }
}
