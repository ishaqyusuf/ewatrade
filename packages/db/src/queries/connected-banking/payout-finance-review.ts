import type { Prisma, PrismaClient } from "../../../generated/prisma/client"
import {
  CONNECTED_BANKING_FINANCE_ROLES,
  type ConnectedBankingActor,
  assertConnectedBankingRole,
} from "./access"
import {
  payoutFinanceSummary,
  payoutFinanceSummarySelect,
} from "./payout-finance-status"

const pageSize = 20

export type ConnectedFinanceReviewCursor = {
  createdAt: Date
  kind: "PAYOUT" | "COLLECTION"
  id: string
}

function beforeCursor(
  kind: ConnectedFinanceReviewCursor["kind"],
  cursor?: ConnectedFinanceReviewCursor,
) {
  if (!cursor) return {}
  if (kind !== cursor.kind)
    return {
      createdAt:
        kind === "COLLECTION"
          ? { lte: cursor.createdAt }
          : { lt: cursor.createdAt },
    }
  return {
    OR: [
      { createdAt: { lt: cursor.createdAt } },
      { createdAt: cursor.createdAt, id: { lt: cursor.id } },
    ],
  }
}

const orderBy = [{ createdAt: "desc" }, { id: "desc" }] as const
const suffix = (value: string | null) =>
  value && /^\d{4}$/.test(value) ? value : null

/** History can require Finance review even after its bank connection is removed. */
export async function listConnectedPayoutFinanceReview(
  db: PrismaClient,
  actor: ConnectedBankingActor,
  input: { cursor?: ConnectedFinanceReviewCursor } = {},
) {
  assertConnectedBankingRole(actor, CONNECTED_BANKING_FINANCE_ROLES)
  const tenant = {
    isActive: true,
    dataClassification: "LIVE",
    qaPurgeStartedAt: null,
    users: {
      some: {
        userId: actor.actorUserId,
        status: "ACTIVE",
        role: { in: [...CONNECTED_BANKING_FINANCE_ROLES] },
      },
    },
  } satisfies Prisma.TenantWhereInput

  const [payouts, collections] = await Promise.all([
    db.connectedBankPayout.findMany({
      where: {
        tenantId: actor.tenantId,
        tenant,
        AND: [
          {
            OR: [
              {
                status: "SUCCEEDED_UNPOSTED",
                OR: [
                  { financePosting: { is: null } },
                  {
                    financePosting: { is: { feeMinor: null } },
                    OR: [
                      { financeConfirmedFeeMinor: null },
                      { financeConfirmedFeeMinor: { gt: 0n } },
                    ],
                  },
                ],
              },
              {
                status: "REVERSED_UNPOSTED",
                OR: [
                  { financePosting: { is: null } },
                  {
                    financePosting: { is: { feeMinor: null } },
                    OR: [
                      { financeConfirmedFeeMinor: null },
                      { financeConfirmedFeeMinor: { gt: 0n } },
                    ],
                  },
                  {
                    financePosting: {
                      is: {
                        corrections: { none: { kind: "PRINCIPAL_RETURN" } },
                      },
                    },
                  },
                  {
                    financePosting: {
                      is: {
                        feeJournalId: { not: null },
                        corrections: {
                          none: {
                            OR: [
                              { kind: "FEE_REFUND" },
                              { combinedFeeRefundJournalId: { not: null } },
                            ],
                          },
                        },
                      },
                    },
                  },
                ],
              },
              { status: "UNKNOWN" },
              { needsReview: true },
            ],
          },
          beforeCursor("PAYOUT", input.cursor),
        ],
      },
      orderBy: [...orderBy],
      take: pageSize + 1,
      select: {
        id: true,
        provider: true,
        environment: true,
        status: true,
        currencyCode: true,
        amountMinor: true,
        providerFeeMinor: true,
        financeConfirmedFeeMinor: true,
        financePosting: { select: payoutFinanceSummarySelect },
        accountSuffix: true,
        settledAt: true,
        reversedAt: true,
        lastObservedAt: true,
        createdAt: true,
      },
    }),
    db.connectedBankingPayment.findMany({
      where: {
        tenantId: actor.tenantId,
        connection: { tenant },
        AND: [
          {
            OR: [
              { status: "NEEDS_REVIEW" },
              { status: "CHECKING", reviewReason: "CHECKOUT_UNCONFIRMED" },
            ],
          },
          beforeCursor("COLLECTION", input.cursor),
        ],
      },
      orderBy: [...orderBy],
      take: pageSize + 1,
      select: {
        id: true,
        provider: true,
        environment: true,
        status: true,
        reviewReason: true,
        observedAmountMinor: true,
        observedPaidAt: true,
        createdAt: true,
        connection: { select: { accountNumberSuffix: true } },
        collectionIntent: {
          select: {
            amountMinor: true,
            currencyCode: true,
            order: { select: { orderNumber: true } },
          },
        },
      },
    }),
  ])

  const rows = [
    ...payouts.map(
      ({
        amountMinor,
        providerFeeMinor,
        accountSuffix,
        financePosting,
        financeConfirmedFeeMinor,
        ...row
      }) => ({
        ...row,
        kind: "PAYOUT" as const,
        amountMinor: amountMinor.toString(),
        providerFeeMinor: providerFeeMinor?.toString() ?? null,
        finance: payoutFinanceSummary({
          status: row.status,
          financePosting,
          financeConfirmedFeeMinor,
        }),
        accountSuffix: suffix(accountSuffix),
      }),
    ),
    ...collections.map(
      ({ connection, collectionIntent, observedAmountMinor, ...row }) => ({
        ...row,
        kind: "COLLECTION" as const,
        amountMinor: String(collectionIntent.amountMinor),
        currencyCode: collectionIntent.currencyCode,
        observedAmountMinor: observedAmountMinor?.toString() ?? null,
        orderNumber: collectionIntent.order.orderNumber,
        accountSuffix: suffix(connection.accountNumberSuffix),
      }),
    ),
  ].sort((left, right) => {
    const time = right.createdAt.getTime() - left.createdAt.getTime()
    if (time) return time
    if (left.kind !== right.kind) return left.kind === "PAYOUT" ? -1 : 1
    return left.id === right.id ? 0 : left.id > right.id ? -1 : 1
  })

  const items = rows.slice(0, pageSize)
  const last = items.at(-1)
  const nextCursor: ConnectedFinanceReviewCursor | null =
    rows.length > pageSize && last
      ? { createdAt: last.createdAt, kind: last.kind, id: last.id }
      : null
  return { items, nextCursor }
}
