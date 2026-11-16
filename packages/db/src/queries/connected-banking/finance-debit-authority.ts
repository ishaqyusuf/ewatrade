import type { Prisma } from "../../../generated/prisma/client"
import { FinanceError } from "../finance/rules"

type Scope = { tenantId: string; bookId: string }

/** Call under the Finance Book lock to serialize all payment sources. */
export async function assertNoOtherConnectedFinancePayment(
  tx: Prisma.TransactionClient,
  input: Scope & {
    obligationKey: string
    excludingPayoutId?: string
    now?: Date
  },
) {
  const outstanding = await tx.connectedBankPayout.findFirst({
    where: {
      tenantId: input.tenantId,
      ...(input.excludingPayoutId
        ? { id: { not: input.excludingPayoutId } }
        : {}),
      AND: [
        { financeInstruction: { path: ["bookId"], equals: input.bookId } },
        {
          financeInstruction: {
            path: ["obligationKey"],
            equals: input.obligationKey,
          },
        },
      ],
      OR: [
        {
          status: "APPROVED",
          dispatchDeadline: { gt: input.now ?? new Date() },
        },
        {
          status: {
            in: [
              "SUBMITTING",
              "PENDING",
              "AWAITING_PROVIDER_AUTHORIZATION",
              "UNKNOWN",
            ],
          },
        },
        { status: "SUCCEEDED_UNPOSTED", financePosting: { is: null } },
        {
          status: "REVERSED_UNPOSTED",
          settledAt: { not: null },
          OR: [
            { financePosting: { is: null } },
            {
              financePosting: {
                is: { corrections: { none: { kind: "PRINCIPAL_RETURN" } } },
              },
            },
          ],
        },
      ],
    },
    select: { id: true },
  })
  if (outstanding)
    throw new FinanceError(
      "CONFLICT",
      "This balance has a connected payout awaiting reconciliation.",
    )
}

/** Internal evidence authority for canonical document commands, under the Book lock. */
export async function assertConnectedFinanceDebit(
  tx: Prisma.TransactionClient,
  input: Scope & {
    accountId: string
    amountMinor: string | bigint
    kind: string
    payoutId?: string
    obligationKey?: string
  },
) {
  if (input.obligationKey && !input.payoutId)
    await assertNoOtherConnectedFinancePayment(tx, {
      ...input,
      obligationKey: input.obligationKey,
    })
  const link = await tx.connectedBankFinanceLink.findUnique({
    where: { activeAccountKey: `${input.bookId}:${input.accountId}` },
    select: {
      id: true,
      revision: true,
      tenantId: true,
      provider: true,
      environment: true,
      sourceFingerprint: true,
    },
  })
  if (!input.payoutId && !link) return
  if (!input.payoutId || !link || link.tenantId !== input.tenantId)
    throw new FinanceError(
      "CONFLICT",
      "Send this payment from the connected bank account.",
    )

  const payout = await tx.connectedBankPayout.findFirst({
    where: {
      id: input.payoutId,
      tenantId: input.tenantId,
      provider: link.provider,
      environment: link.environment,
      sourceFingerprint: link.sourceFingerprint,
      amountMinor: BigInt(input.amountMinor),
      status: { in: ["SUCCEEDED_UNPOSTED", "REVERSED_UNPOSTED"] },
      settledAt: { not: null },
      financePosting: { is: null },
      AND: [
        { financeInstruction: { path: ["bookId"], equals: input.bookId } },
        {
          financeInstruction: { path: ["accountId"], equals: input.accountId },
        },
        { financeInstruction: { path: ["kind"], equals: input.kind } },
        { financeInstruction: { path: ["sourceLinkId"], equals: link.id } },
        {
          financeInstruction: {
            path: ["sourceLinkRevision"],
            equals: link.revision,
          },
        },
        ...(input.obligationKey
          ? [
              {
                financeInstruction: {
                  path: ["obligationKey"],
                  equals: input.obligationKey,
                },
              },
            ]
          : []),
      ],
    },
    select: { id: true },
  })
  if (!payout)
    throw new FinanceError(
      "CONFLICT",
      "Verified bank evidence is required to record this payment.",
    )
}
