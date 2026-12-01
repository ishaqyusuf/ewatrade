import { Prisma, type PrismaClient } from "../../generated/prisma/client"
import {
  CommercialPaymentMethod,
  CommercialPaymentType,
} from "../../generated/prisma/enums"

export type CommercialPaymentMethodFilter =
  | "bank_transfer"
  | "card"
  | "cash"
  | "other"
  | "pos"

/** Filters shared by the received-payments list and its totals. */
export type CommercialPaymentListFilter = {
  createdByUserId?: string
  methods?: CommercialPaymentMethodFilter[]
  query?: string
  recordedAfter?: Date
  recordedBefore?: Date
  storeId?: string
  tenantId: string
}

// Lower-case form of the name lists show for an order without a customer.
const WALK_IN_LABEL = "walk-in customer"

const METHOD = {
  bank_transfer: CommercialPaymentMethod.BANK_TRANSFER,
  card: CommercialPaymentMethod.CARD,
  cash: CommercialPaymentMethod.CASH,
  other: CommercialPaymentMethod.OTHER,
  pos: CommercialPaymentMethod.POS,
} as const

/**
 * Received payments in the caller's Order scope: money in only (refunds and
 * customer-credit settlements stay with their orders). Search matches the
 * reference, the team member who recorded it, and the order's number and
 * customer. Orders without a customer show as "Walk-in customer", so a search
 * for part of that label finds them too.
 */
export async function prepareCommercialPaymentFilter(
  db: Pick<PrismaClient, "user">,
  input: CommercialPaymentListFilter,
) {
  const query = input.query?.trim()
  const matchingActors = query
    ? await db.user.findMany({
        select: { id: true },
        where: {
          memberships: { some: { tenantId: input.tenantId } },
          OR: [
            { displayName: { contains: query, mode: "insensitive" } },
            { email: { contains: query, mode: "insensitive" } },
            { name: { contains: query, mode: "insensitive" } },
          ],
        },
      })
    : []
  const methods = input.methods?.length
    ? [...new Set(input.methods)].map((method) => METHOD[method])
    : undefined
  const baseWhere: Prisma.CommercialOrderPaymentWhereInput = {
    tenantId: input.tenantId,
    order: {
      is: {
        tenantId: input.tenantId,
        storeId: input.storeId,
        createdByUserId: input.createdByUserId,
      },
    },
    type: CommercialPaymentType.PAYMENT,
    method: methods
      ? { in: methods }
      : { not: CommercialPaymentMethod.CUSTOMER_CREDIT },
    ...(input.recordedAfter || input.recordedBefore
      ? {
          recordedAt: {
            ...(input.recordedAfter ? { gte: input.recordedAfter } : {}),
            ...(input.recordedBefore ? { lt: input.recordedBefore } : {}),
          },
        }
      : {}),
  }
  const actorIds = matchingActors.map((actor) => actor.id)
  const where = query
    ? ({
        ...baseWhere,
        OR: [
          { reference: { contains: query, mode: "insensitive" } },
          {
            recordedByUserId: {
              in: actorIds,
            },
          },
          {
            order: {
              is: {
                OR: [
                  { customerEmail: { contains: query, mode: "insensitive" } },
                  { customerName: { contains: query, mode: "insensitive" } },
                  { customerPhone: { contains: query, mode: "insensitive" } },
                  { orderNumber: { contains: query, mode: "insensitive" } },
                  ...(WALK_IN_LABEL.includes(query.toLowerCase())
                    ? [{ customerName: null }, { customerName: "" }]
                    : []),
                ],
              },
            },
          },
        ],
      } satisfies Prisma.CommercialOrderPaymentWhereInput)
    : baseWhere
  const clauses = [
    Prisma.sql`p."tenantId" = ${input.tenantId}`,
    Prisma.sql`o."tenantId" = ${input.tenantId}`,
    Prisma.sql`p.type = 'PAYMENT'`,
    methods
      ? Prisma.sql`p.method::text IN (${Prisma.join(methods)})`
      : Prisma.sql`p.method <> 'CUSTOMER_CREDIT'`,
  ]
  if (input.storeId !== undefined)
    clauses.push(Prisma.sql`o."storeId" = ${input.storeId}`)
  if (input.createdByUserId !== undefined)
    clauses.push(Prisma.sql`o."createdByUserId" = ${input.createdByUserId}`)
  if (input.recordedAfter)
    clauses.push(Prisma.sql`p."recordedAt" >= ${input.recordedAfter}`)
  if (input.recordedBefore)
    clauses.push(Prisma.sql`p."recordedAt" < ${input.recordedBefore}`)
  if (query) {
    const pattern = `%${query}%`
    const matches = [
      Prisma.sql`p.reference ILIKE ${pattern}`,
      Prisma.sql`o."orderNumber" ILIKE ${pattern}`,
      Prisma.sql`o."customerEmail" ILIKE ${pattern}`,
      Prisma.sql`o."customerName" ILIKE ${pattern}`,
      Prisma.sql`o."customerPhone" ILIKE ${pattern}`,
    ]
    if (actorIds.length)
      matches.push(
        Prisma.sql`p."recordedByUserId" IN (${Prisma.join(actorIds)})`,
      )
    if (WALK_IN_LABEL.includes(query.toLowerCase()))
      matches.push(
        Prisma.sql`(o."customerName" IS NULL OR o."customerName" = '')`,
      )
    clauses.push(Prisma.sql`(${Prisma.join(matches, " OR ")})`)
  }
  return { where, predicate: Prisma.join(clauses, " AND ") }
}

export async function commercialPaymentListWhere(
  db: Pick<PrismaClient, "user">,
  input: CommercialPaymentListFilter,
) {
  return (await prepareCommercialPaymentFilter(db, input)).where
}

type MethodTotal = {
  amountMinor: number
  count: number
  method: CommercialPaymentMethod
}
type CurrencyTotal = {
  byMethod: MethodTotal[]
  currencyCode: string
  totalAmountMinor: number
  totalCount: number
}

/** Group by the related order currency and payment method in the same snapshot. */
export async function readCommercialPaymentTotals(
  db: Pick<PrismaClient, "$queryRaw">,
  predicate: Prisma.Sql,
) {
  const rows = await db.$queryRaw<
    {
      amountMinor: bigint
      count: bigint
      currencyCode: string
      method: CommercialPaymentMethod
    }[]
  >(Prisma.sql`
    SELECT o."currencyCode", p.method, SUM(p."amountMinor") AS "amountMinor", COUNT(*) AS count
    FROM "CommercialOrderPayment" p JOIN "CommercialOrder" o ON o.id = p."orderId"
    WHERE ${predicate}
    GROUP BY o."currencyCode", p.method
    ORDER BY o."currencyCode", p.method
  `)
  const currencies = new Map<string, CurrencyTotal>()
  let totalCount = 0
  for (const row of rows) {
    const currency = currencies.get(row.currencyCode) ?? {
      byMethod: [],
      currencyCode: row.currencyCode,
      totalAmountMinor: 0,
      totalCount: 0,
    }
    const count = Number(row.count)
    const amountMinor = Number(row.amountMinor)
    currency.byMethod.push({ amountMinor, count, method: row.method })
    currency.totalAmountMinor += amountMinor
    currency.totalCount += count
    currencies.set(row.currencyCode, currency)
    totalCount += count
  }
  return { currencyTotals: [...currencies.values()], totalCount }
}

export async function getCommercialPaymentTotals(
  db: Pick<PrismaClient, "$queryRaw" | "user">,
  input: CommercialPaymentListFilter,
) {
  const { predicate } = await prepareCommercialPaymentFilter(db, input)
  return readCommercialPaymentTotals(db, predicate)
}
