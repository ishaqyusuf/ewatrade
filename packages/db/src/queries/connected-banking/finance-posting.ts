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
  billPaymentRequestSchema,
  expensePaymentRequestSchema,
  postBillPayout,
  reviewBillPayout,
} from "./finance-bill-payout"
import { assertNoOtherConnectedFinancePayment } from "./finance-debit-authority"
import {
  type ConnectedFinanceSource,
  assertConnectedFinanceAccess,
  connectedFinanceEnvironmentMatches,
  connectedFinanceTenantScope,
  financeAccountMatchesBankSource,
  readConnectedFinanceSourceLink,
} from "./finance-source-link"
import {
  postSupplierPayout,
  purchasePaymentRequestSchema,
  reviewSupplierPayout,
  supplierAdvanceRequestSchema,
  supplierOpeningPaymentRequestSchema,
} from "./finance-supplier-payout"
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
const obligation = { obligationKey: z.string().min(1).max(160) }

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
    billPaymentRequestSchema,
    expensePaymentRequestSchema,
    purchasePaymentRequestSchema,
    supplierAdvanceRequestSchema,
    supplierOpeningPaymentRequestSchema,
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
  billPaymentRequestSchema.extend({ ...savedBase, ...obligation }),
  expensePaymentRequestSchema.extend(savedBase),
  purchasePaymentRequestSchema.extend({ ...savedBase, ...obligation }),
  supplierAdvanceRequestSchema.extend(savedBase),
  supplierOpeningPaymentRequestSchema.extend({ ...savedBase, ...obligation }),
])

type FinanceDraft = ConnectedPayoutFinanceRequest

function financeObligation(instruction: FinanceDraft) {
  if (
    instruction.kind === "BILL_PAYMENT" ||
    instruction.kind === "PURCHASE_PAYMENT"
  )
    return `bill:${instruction.billId}`
  if (instruction.kind === "SUPPLIER_OPENING_PAYMENT")
    return `supplier-opening:${instruction.supplierId}`
  return null
}

async function reviewFinancePayout(
  tx: Tx,
  book: Awaited<ReturnType<typeof lockFinanceBook>>,
  instruction: FinanceDraft,
  context: {
    tenantId: string
    actorUserId: string
    amountMinor: string
    effectiveAt: Date
    excludingPayoutId?: string
  },
) {
  const obligationKey = financeObligation(instruction)
  if (obligationKey)
    await assertNoOtherConnectedFinancePayment(tx, {
      tenantId: context.tenantId,
      bookId: book.id,
      obligationKey,
      excludingPayoutId: context.excludingPayoutId,
      now: context.effectiveAt,
    })
  if (
    instruction.kind === "TRANSFER" ||
    instruction.kind === "OWNER_WITHDRAWAL"
  ) {
    await reviewFinanceMoneySources(tx, { ...instruction, ...context }, book)
  } else if (
    instruction.kind === "BILL_PAYMENT" ||
    instruction.kind === "EXPENSE_PAYMENT"
  ) {
    await reviewBillPayout(tx, book, instruction, context)
  } else {
    await reviewSupplierPayout(tx, book, instruction, context)
  }
}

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
      "Start this payout from its Finance form.",
    )
}

export async function assertConnectedPayoutFinanceBinding(
  tx: Tx,
  input: ConnectedFinanceSource & {
    financeInstruction: unknown
    actorUserId: string
    amountMinor: bigint
    now: Date
    id: string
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

  await reviewFinancePayout(tx, book, instruction, {
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    amountMinor: input.amountMinor.toString(),
    effectiveAt: input.now,
    excludingPayoutId: input.id,
  })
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
  await reviewFinancePayout(tx, book, draft, {
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    amountMinor,
    effectiveAt: input.now,
  })
  const base = {
    ...draft,
    sourceLinkId: link.id,
    sourceLinkRevision: link.revision,
  }
  if (
    draft.kind === "BILL_PAYMENT" ||
    draft.kind === "PURCHASE_PAYMENT" ||
    draft.kind === "SUPPLIER_OPENING_PAYMENT"
  )
    return {
      ...draft,
      sourceLinkId: link.id,
      sourceLinkRevision: link.revision,
      obligationKey: financeObligation(draft)!,
    }
  if (draft.kind !== "TRANSFER") return base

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
  const total = payout.amountMinor + (payout.financeConfirmedFeeMinor ?? 0n)
  const where = {
    tenantId: payout.tenantId,
    sourceFingerprint: payout.sourceFingerprint,
    providerReferenceFingerprint: { in: fingerprints },
    identityStrength: "STABLE",
    direction: "DEBIT",
    currencyCode: "NGN",
    amountMinor:
      total > payout.amountMinor && total <= 9_223_372_036_854_775_807n
        ? { in: [payout.amountMinor, total] }
        : payout.amountMinor,
    evidenceConflictAt: null,
    occurredAt: { gte: payout.approvedAt, lte: now },
  } satisfies Prisma.BankStatementEntryWhereInput
  const select = {
    id: true,
    occurredAt: true,
    observedAt: true,
    providerReferenceFingerprint: true,
    financeMatch: { select: { id: true } },
  } as const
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
  if (
    lockedMatches.length !== 1 ||
    current?.id !== first.id ||
    current.financeMatch
  )
    return null
  const reference = references.find(
    (value) =>
      bankStatementObservationFingerprint(payout, "reference", value) ===
      current.providerReferenceFingerprint,
  )
  if (
    !reference ||
    (await tx.connectedBankPayout.findFirst({
      where: {
        id: { not: payout.id },
        tenantId: payout.tenantId,
        sourceFingerprint: payout.sourceFingerprint,
        OR: [
          { providerReference: reference },
          { providerTransferRef: reference },
        ],
      },
      select: { id: true },
    }))
  )
    return null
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

/** Route the saved instruction to its existing Finance command only after
 * the provider outcome and the booked debit agree. */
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

      const effect = {
        ...actor,
        payoutId: payout.id,
        amountMinor: payout.amountMinor.toString(),
        effectiveAt: debit.occurredAt,
      }
      let journalId: string
      if (
        instruction.kind === "TRANSFER" ||
        instruction.kind === "OWNER_WITHDRAWAL"
      ) {
        const clientCommandId = `connected-payout:${payout.id}`
        await recordFinanceMoneyMovementInTransaction(
          tx,
          { ...instruction, ...effect, clientCommandId },
          { connectedPayoutId: payout.id },
        )
        const journal = await tx.financeJournalEntry.findUniqueOrThrow({
          where: {
            bookId_sourceKind_sourceId: {
              bookId: book.id,
              sourceKind: instruction.kind,
              sourceId: clientCommandId,
            },
          },
          select: { id: true },
        })
        journalId = journal.id
      } else if (
        instruction.kind === "BILL_PAYMENT" ||
        instruction.kind === "EXPENSE_PAYMENT"
      ) {
        journalId = await postBillPayout(tx, instruction, effect)
      } else {
        journalId = await postSupplierPayout(tx, instruction, effect)
      }
      const journal = await tx.financeJournalEntry.findFirst({
        where: {
          id: journalId,
          bookId: book.id,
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
