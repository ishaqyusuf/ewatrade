import { createHash } from "node:crypto"
import {
  type OwnProductReviewState,
  type ProductReviewHideReason,
  type ProductReviewOptionAverage,
  type ProductReviewStars,
  type ProductReviewSummaryView,
  type PublicProductReview,
  type PublicProductReviewPage,
  REVIEW_PAGE_SIZE,
  REVIEW_WINDOW_DAYS,
  type StorefrontReviewAccount,
  productReviewDeleteSchema,
  productReviewHideSchema,
  productReviewReplySchema,
  productReviewRevisionSchema,
  productReviewWriteSchema,
  reviewerDisplayName,
  summaryAverage,
} from "@ewatrade/storefront-contracts/reviews"
import { Prisma, type PrismaClient } from "../../generated/prisma/client"
import type { DbClient } from "./types"

/**
 * Product reviews (storefront reviews plan RV-01). One rule decides who may
 * review, used by every surface: a signed-in storefront customer of this business
 * who received the product, online (fulfilled order request linked to them) or in
 * the shop (completed order matched by their verified phone or email, decision D1),
 * within 12 months (D2), and not refunded or fully returned.
 */

export type ProductReviewErrorCode =
  | "NOT_ELIGIBLE"
  | "NOT_FOUND"
  | "STALE"
  | "RATE_LIMITED"
  | "INVALID"

export class ProductReviewError extends Error {
  readonly code: ProductReviewErrorCode
  constructor(code: ProductReviewErrorCode, message: string) {
    super(message)
    this.name = "ProductReviewError"
    this.code = code
  }
}

const stale = () =>
  new ProductReviewError(
    "STALE",
    "This review changed since you opened it. Refresh and try again.",
  )
const notFound = () =>
  new ProductReviewError("NOT_FOUND", "This review isn't available.")

/** Writes per customer per hour (create, edit, delete together). */
export const REVIEW_WRITES_PER_HOUR = 10
const DAY_MS = 24 * 60 * 60_000

const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex")
const textHash = (review: {
  rating: number
  title: string | null
  body: string | null
}) => sha256(JSON.stringify([review.rating, review.title, review.body]))

/**
 * Phone forms a shop order may hold for one verified number: E.164, without the
 * plus, and the 11-digit national form (0 + last 10 digits) the shop screens save.
 */
export function reviewPhoneCandidates(phoneE164: string | null | undefined) {
  if (!phoneE164) return []
  const digits = phoneE164.replace(/[^\d]/g, "")
  if (digits.length < 8) return []
  const forms = new Set([`+${digits}`, digits])
  if (digits.length > 10) forms.add(`0${digits.slice(-10)}`)
  return [...forms]
}

export type ReviewEligibility = {
  eligible: boolean
  source: "ONLINE_ORDER" | "SHOP_ORDER" | null
  storeId: string | null
  orderRequestId: string | null
  commercialOrderId: string | null
  /** Customer-facing order reference, for the business's review sheet. */
  orderRef: string | null
  optionName: string | null
  fulfilledAt: Date | null
  existingReviewId: string | null
}

type EligibilityRow = {
  orderRequestId: string | null
  commercialOrderId: string | null
  storeId: string
  orderRef: string
  optionName: string
  fulfilledAt: Date
}

async function onlinePurchase(
  db: DbClient,
  input: { tenantId: string; customerId: string; catalogItemId: string },
  since: Date,
) {
  const rows = await db.$queryRaw<EligibilityRow[]>`
    SELECT r."id" AS "orderRequestId", r."confirmedOrderId" AS "commercialOrderId",
      r."storeId", r."reference" AS "orderRef", l."optionName",
      COALESCE(r."readyAt", co."completedAt") AS "fulfilledAt"
    FROM "StorefrontOrderRequest" r
    JOIN "StorefrontOrderRequestLine" l ON l."requestId" = r."id"
    LEFT JOIN "CommercialOrder" co ON co."id" = r."confirmedOrderId"
    WHERE r."tenantId" = ${input.tenantId}
      AND r."customerId" = ${input.customerId}
      AND l."catalogItemId" = ${input.catalogItemId}
      AND r."status" = 'CONFIRMED'
      AND r."cancelledAt" IS NULL
      AND (co."id" IS NULL OR co."status" NOT IN ('CANCELLED', 'REFUNDED'))
      AND (r."readyAt" IS NOT NULL OR co."status" = 'COMPLETED')
      AND COALESCE(r."readyAt", co."completedAt") >= ${since}
      AND NOT EXISTS (
        SELECT 1 FROM "CommercialOrderLine" col
        WHERE col."orderId" = co."id" AND col."offeringId" = l."offeringId"
          AND (SELECT COALESCE(SUM(pr."quantity"), 0) FROM "ProductReturn" pr
               WHERE pr."orderLineId" = col."id") >= col."quantity")
    ORDER BY "fulfilledAt" DESC
    LIMIT 1`
  return rows[0] ?? null
}

async function shopPurchase(
  db: DbClient,
  input: { tenantId: string; catalogItemId: string },
  contact: { phones: string[]; email: string | null },
  since: Date,
) {
  if (!contact.phones.length && !contact.email) return null
  const phones = contact.phones.length ? contact.phones : ["-"]
  const email = contact.email ?? "-"
  const rows = await db.$queryRaw<EligibilityRow[]>`
    SELECT NULL AS "orderRequestId", co."id" AS "commercialOrderId", co."storeId",
      co."orderNumber" AS "orderRef", o."name" AS "optionName",
      co."completedAt" AS "fulfilledAt"
    FROM "CommercialOrder" co
    JOIN "CommercialOrderLine" col ON col."orderId" = co."id"
    JOIN "SellableOffering" o ON o."id" = col."offeringId"
    LEFT JOIN "Customer" c ON c."tenantId" = co."tenantId" AND c."id" = co."customerId"
    WHERE co."tenantId" = ${input.tenantId}
      AND co."status" = 'COMPLETED'
      AND co."completedAt" >= ${since}
      AND o."catalogItemId" = ${input.catalogItemId}
      AND (
        regexp_replace(COALESCE(co."customerPhone", ''), '[^0-9+]', '', 'g') IN (${Prisma.join(phones)})
        OR c."normalizedPhone" IN (${Prisma.join(phones)})
        OR lower(trim(COALESCE(co."customerEmail", ''))) = ${email}
        OR c."normalizedEmail" = ${email}
      )
      AND (SELECT COALESCE(SUM(pr."quantity"), 0) FROM "ProductReturn" pr
           WHERE pr."orderLineId" = col."id") < col."quantity"
    ORDER BY co."completedAt" DESC
    LIMIT 1`
  return rows[0] ?? null
}

/** The one buyer check. Two indexed statements at most, then the existing review. */
export async function findReviewEligibility(
  db: DbClient,
  input: {
    tenantId: string
    customerId: string
    catalogItemId: string
    now?: Date
  },
): Promise<ReviewEligibility> {
  const now = input.now ?? new Date()
  const since = new Date(now.getTime() - REVIEW_WINDOW_DAYS * DAY_MS)
  const customer = await db.storefrontCustomer.findFirst({
    where: { id: input.customerId, tenantId: input.tenantId },
    select: { phoneE164: true, emailNormalized: true },
  })
  const existing = customer
    ? await db.productReview.findUnique({
        where: {
          tenantId_catalogItemId_customerId: {
            tenantId: input.tenantId,
            catalogItemId: input.catalogItemId,
            customerId: input.customerId,
          },
        },
        select: { id: true },
      })
    : null
  const none: ReviewEligibility = {
    eligible: false,
    source: null,
    storeId: null,
    orderRequestId: null,
    commercialOrderId: null,
    orderRef: null,
    optionName: null,
    fulfilledAt: null,
    existingReviewId: existing?.id ?? null,
  }
  if (!customer) return none
  const online = await onlinePurchase(db, input, since)
  const found =
    online ??
    (await shopPurchase(
      db,
      input,
      {
        phones: reviewPhoneCandidates(customer.phoneE164),
        email: customer.emailNormalized,
      },
      since,
    ))
  if (!found) return none
  return {
    eligible: true,
    source: online ? "ONLINE_ORDER" : "SHOP_ORDER",
    storeId: found.storeId,
    orderRequestId: found.orderRequestId,
    commercialOrderId: found.commercialOrderId,
    orderRef: found.orderRef,
    optionName: found.optionName,
    fulfilledAt: found.fulfilledAt,
    existingReviewId: existing?.id ?? null,
  }
}

/* ------------------------------------------------------------------ summary */

type Delta = { add?: number; remove?: number }

/** Published reviews only. Same transaction as the review write. */
async function applySummaryDelta(
  tx: Prisma.TransactionClient,
  key: { tenantId: string; catalogItemId: string },
  delta: Delta,
) {
  const star = (n: number) =>
    (delta.add === n ? 1 : 0) - (delta.remove === n ? 1 : 0)
  const count = (delta.add ? 1 : 0) - (delta.remove ? 1 : 0)
  const sum = (delta.add ?? 0) - (delta.remove ?? 0)
  if (!count && !sum && [1, 2, 3, 4, 5].every((n) => star(n) === 0)) return
  await tx.$executeRaw`
    INSERT INTO "ProductReviewSummary"
      ("tenantId", "catalogItemId", "reviewCount", "ratingSum",
       "star1", "star2", "star3", "star4", "star5", "updatedAt")
    VALUES (${key.tenantId}, ${key.catalogItemId}, ${count}, ${sum},
      ${star(1)}, ${star(2)}, ${star(3)}, ${star(4)}, ${star(5)}, now())
    ON CONFLICT ("tenantId", "catalogItemId") DO UPDATE SET
      "reviewCount" = "ProductReviewSummary"."reviewCount" + EXCLUDED."reviewCount",
      "ratingSum" = "ProductReviewSummary"."ratingSum" + EXCLUDED."ratingSum",
      "star1" = "ProductReviewSummary"."star1" + EXCLUDED."star1",
      "star2" = "ProductReviewSummary"."star2" + EXCLUDED."star2",
      "star3" = "ProductReviewSummary"."star3" + EXCLUDED."star3",
      "star4" = "ProductReviewSummary"."star4" + EXCLUDED."star4",
      "star5" = "ProductReviewSummary"."star5" + EXCLUDED."star5",
      "updatedAt" = now()`
}

type SummaryRow = {
  reviewCount: number
  ratingSum: number
  star1: number
  star2: number
  star3: number
  star4: number
  star5: number
}

export function summaryView(row: SummaryRow | null): ProductReviewSummaryView {
  if (!row || row.reviewCount <= 0)
    return { count: 0, average: null, stars: [0, 0, 0, 0, 0] }
  return {
    count: row.reviewCount,
    average: summaryAverage(row.ratingSum, row.reviewCount),
    stars: [row.star1, row.star2, row.star3, row.star4, row.star5],
  }
}

const summarySelect = {
  catalogItemId: true,
  reviewCount: true,
  ratingSum: true,
  star1: true,
  star2: true,
  star3: true,
  star4: true,
  star5: true,
} as const

/** Card stars for a listing: one statement for the whole page of items. */
export async function getProductReviewSummaries(
  db: DbClient,
  input: { tenantId: string; catalogItemIds: readonly string[] },
) {
  const ids = [...new Set(input.catalogItemIds)].slice(0, 500)
  if (!ids.length) return new Map<string, ProductReviewSummaryView>()
  const rows = await db.productReviewSummary.findMany({
    where: {
      tenantId: input.tenantId,
      catalogItemId: { in: ids },
      reviewCount: { gt: 0 },
    },
    select: summarySelect,
  })
  return new Map(rows.map((row) => [row.catalogItemId, summaryView(row)]))
}

/** Average per option bought (published reviews). */
async function optionAverages(
  db: DbClient,
  key: { tenantId: string; catalogItemId: string },
): Promise<ProductReviewOptionAverage[]> {
  const rows = await db.productReview.groupBy({
    by: ["optionName"],
    where: { ...key, status: "PUBLISHED" },
    _count: { _all: true },
    _avg: { rating: true },
    orderBy: { optionName: "asc" },
    take: 40,
  })
  return rows.map((row) => ({
    optionName: row.optionName,
    count: row._count._all,
    average: Math.round((row._avg.rating ?? 0) * 10) / 10,
  }))
}

/* ------------------------------------------------------------- public read */

const publicSelect = {
  id: true,
  rating: true,
  title: true,
  body: true,
  optionName: true,
  createdAt: true,
  revision: true,
  merchantReply: true,
  merchantRepliedAt: true,
  customer: { select: { displayName: true } },
  // "Edited" means the buyer's latest write was an edit; business replies and
  // hides also bump the revision, so the revision alone can't say it.
  auditEvents: {
    where: {
      action: {
        in: ["PUBLISHED", "EDITED"] as ("PUBLISHED" | "EDITED")[],
      },
    },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { action: true },
  },
} as const

type PublicRow = {
  id: string
  rating: number
  title: string | null
  body: string | null
  optionName: string
  createdAt: Date
  revision: number
  merchantReply: string | null
  merchantRepliedAt: Date | null
  customer: { displayName: string | null }
  auditEvents: { action: string }[]
}

function publicReview(row: PublicRow): PublicProductReview {
  return {
    id: row.id,
    rating: row.rating,
    title: row.title,
    body: row.body,
    reviewer: reviewerDisplayName(row.customer.displayName),
    optionName: row.optionName,
    createdAt: row.createdAt.toISOString(),
    edited: row.auditEvents[0]?.action === "EDITED",
    reply:
      row.merchantReply && row.merchantRepliedAt
        ? { text: row.merchantReply, at: row.merchantRepliedAt.toISOString() }
        : null,
  }
}

function encodeCursor(row: { createdAt: Date; id: string }) {
  return Buffer.from(`${row.createdAt.toISOString()}|${row.id}`).toString(
    "base64url",
  )
}
function decodeCursor(cursor: string | null | undefined) {
  if (!cursor || cursor.length > 120) return null
  const [at, id] = Buffer.from(cursor, "base64url").toString().split("|")
  const date = at ? new Date(at) : null
  return date && !Number.isNaN(date.getTime()) && id ? { at: date, id } : null
}
const afterCursor = (cursor: ReturnType<typeof decodeCursor>) =>
  cursor
    ? {
        OR: [
          { createdAt: { lt: cursor.at } },
          { createdAt: cursor.at, id: { lt: cursor.id } },
        ],
      }
    : {}

/** Published reviews only, newest first, 10 a page. Hidden reviews never appear. */
export async function listPublicProductReviews(
  db: DbClient,
  input: {
    tenantId: string
    catalogItemId: string
    stars?: number | null
    optionName?: string | null
    cursor?: string | null
    limit?: number
  },
): Promise<PublicProductReviewPage> {
  const key = { tenantId: input.tenantId, catalogItemId: input.catalogItemId }
  const limit = Math.min(Math.max(input.limit ?? REVIEW_PAGE_SIZE, 1), 20)
  const stars =
    input.stars && input.stars >= 1 && input.stars <= 5 ? input.stars : null
  const [summary, options, rows] = await Promise.all([
    db.productReviewSummary.findUnique({
      where: { tenantId_catalogItemId: key },
      select: summarySelect,
    }),
    optionAverages(db, key),
    db.productReview.findMany({
      where: {
        ...key,
        status: "PUBLISHED",
        ...(stars ? { rating: stars } : {}),
        ...(input.optionName
          ? { optionName: input.optionName.slice(0, 120) }
          : {}),
        ...afterCursor(decodeCursor(input.cursor)),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      select: publicSelect,
    }),
  ])
  const page = rows.slice(0, limit)
  const last = page[page.length - 1]
  return {
    summary: summaryView(summary),
    options: options.length > 1 ? options : [],
    reviews: page.map(publicReview),
    nextCursor: rows.length > limit && last ? encodeCursor(last) : null,
  }
}

/** What the product page shows this customer about writing a review. */
export async function getOwnProductReviewState(
  db: DbClient,
  input: {
    tenantId: string
    customerId: string | null | undefined
    catalogItemId: string
  },
): Promise<OwnProductReviewState> {
  if (!input.customerId) return { kind: "signed-out" }
  const own = await db.productReview.findUnique({
    where: {
      tenantId_catalogItemId_customerId: {
        tenantId: input.tenantId,
        catalogItemId: input.catalogItemId,
        customerId: input.customerId,
      },
    },
    select: {
      ...publicSelect,
      status: true,
      hiddenReason: true,
      hiddenNote: true,
    },
  })
  if (own && own.status !== "REMOVED_BY_CUSTOMER")
    return {
      kind: "reviewed",
      review: {
        ...publicReview(own),
        revision: own.revision,
        hidden:
          own.status === "HIDDEN" && own.hiddenReason
            ? { reason: own.hiddenReason, note: own.hiddenNote }
            : null,
      },
    }
  const eligibility = await findReviewEligibility(db, {
    tenantId: input.tenantId,
    customerId: input.customerId,
    catalogItemId: input.catalogItemId,
  })
  return eligibility.eligible &&
    eligibility.optionName &&
    eligibility.fulfilledAt &&
    eligibility.orderRef
    ? {
        kind: "can-review",
        optionName: eligibility.optionName,
        boughtAt: eligibility.fulfilledAt.toISOString(),
        orderRef: eligibility.orderRef,
      }
    : { kind: "not-eligible" }
}

/* --------------------------------------------------------- customer writes */

async function assertWriteAllowance(
  db: DbClient,
  input: { tenantId: string; customerId: string },
) {
  const recent = await db.productReviewAuditEvent.count({
    where: {
      tenantId: input.tenantId,
      actorCustomerId: input.customerId,
      createdAt: { gte: new Date(Date.now() - 60 * 60_000) },
    },
  })
  if (recent >= REVIEW_WRITES_PER_HOUR)
    throw new ProductReviewError(
      "RATE_LIMITED",
      "You've changed a lot of reviews just now. Try again in an hour.",
    )
}

const ownSelect = {
  id: true,
  tenantId: true,
  catalogItemId: true,
  customerId: true,
  status: true,
  rating: true,
  title: true,
  body: true,
  revision: true,
  hiddenAt: true,
  clientOperationId: true,
} as const

/**
 * Write or edit the customer's review. The server re-checks the purchase on every
 * write. A repeated submit with the same operation id returns the saved review.
 * Editing never unhides: a review the business hid stays hidden until it is shown
 * again by the business, including after delete and re-post.
 */
export async function submitProductReview(
  db: PrismaClient,
  input: { tenantId: string; customerId: string; review: unknown },
) {
  const value = productReviewWriteSchema.parse(input.review)
  const key = {
    tenantId: input.tenantId,
    catalogItemId: value.catalogItemId,
    customerId: input.customerId,
  }
  const current = await db.productReview.findUnique({
    where: { tenantId_catalogItemId_customerId: key },
    select: ownSelect,
  })
  if (current?.clientOperationId === value.clientOperationId)
    return { reviewId: current.id, revision: current.revision, replayed: true }
  await assertWriteAllowance(db, key)
  const eligibility = await findReviewEligibility(db, key)
  if (!eligibility.eligible || !eligibility.storeId || !eligibility.optionName)
    throw new ProductReviewError(
      "NOT_ELIGIBLE",
      "Only customers who received this item can review it.",
    )
  const live = current && current.status !== "REMOVED_BY_CUSTOMER"
  if (live && value.expectedRevision !== current.revision) throw stale()
  const next = {
    rating: value.rating,
    title: value.title,
    body: value.body,
  }
  return db.$transaction(async (tx) => {
    if (!current) {
      const created = await tx.productReview.create({
        data: {
          ...key,
          storeId: eligibility.storeId as string,
          source: eligibility.source as "ONLINE_ORDER" | "SHOP_ORDER",
          sourceOrderRequestId: eligibility.orderRequestId,
          sourceCommercialOrderId: eligibility.commercialOrderId,
          optionName: eligibility.optionName as string,
          ...next,
          clientOperationId: value.clientOperationId,
        },
        select: { id: true, revision: true },
      })
      await tx.productReviewAuditEvent.create({
        data: {
          tenantId: key.tenantId,
          reviewId: created.id,
          action: "PUBLISHED",
          actorCustomerId: key.customerId,
          afterHash: textHash(next),
        },
      })
      await applySummaryDelta(tx, key, { add: value.rating })
      return {
        reviewId: created.id,
        revision: created.revision,
        replayed: false,
      }
    }
    const status = current.hiddenAt ? "HIDDEN" : "PUBLISHED"
    const updated = await tx.productReview.updateMany({
      where: { id: current.id, revision: current.revision },
      data: {
        ...next,
        status,
        // A re-post after delete records the purchase that proves it now.
        ...(live
          ? {}
          : {
              storeId: eligibility.storeId as string,
              source: eligibility.source as "ONLINE_ORDER" | "SHOP_ORDER",
              sourceOrderRequestId: eligibility.orderRequestId,
              sourceCommercialOrderId: eligibility.commercialOrderId,
              optionName: eligibility.optionName as string,
            }),
        revision: { increment: 1 },
        clientOperationId: value.clientOperationId,
      },
    })
    if (updated.count !== 1) throw stale()
    await tx.productReviewAuditEvent.create({
      data: {
        tenantId: key.tenantId,
        reviewId: current.id,
        action: live ? "EDITED" : "PUBLISHED",
        actorCustomerId: key.customerId,
        beforeHash: textHash(current),
        afterHash: textHash(next),
      },
    })
    await applySummaryDelta(tx, key, {
      remove: current.status === "PUBLISHED" ? current.rating : undefined,
      add: status === "PUBLISHED" ? value.rating : undefined,
    })
    return {
      reviewId: current.id,
      revision: current.revision + 1,
      replayed: false,
    }
  })
}

/** The customer removes their own review; it leaves the list and the summary. */
export async function deleteOwnProductReview(
  db: PrismaClient,
  input: { tenantId: string; customerId: string; review: unknown },
) {
  const value = productReviewDeleteSchema.parse(input.review)
  const current = await db.productReview.findFirst({
    where: {
      id: value.reviewId,
      tenantId: input.tenantId,
      customerId: input.customerId,
      status: { not: "REMOVED_BY_CUSTOMER" },
    },
    select: ownSelect,
  })
  if (!current) throw notFound()
  if (current.revision !== value.expectedRevision) throw stale()
  await assertWriteAllowance(db, input)
  return db.$transaction(async (tx) => {
    const updated = await tx.productReview.updateMany({
      where: { id: current.id, revision: current.revision },
      data: { status: "REMOVED_BY_CUSTOMER", revision: { increment: 1 } },
    })
    if (updated.count !== 1) throw stale()
    await tx.productReviewAuditEvent.create({
      data: {
        tenantId: input.tenantId,
        reviewId: current.id,
        action: "REMOVED_BY_CUSTOMER",
        actorCustomerId: input.customerId,
        beforeHash: textHash(current),
      },
    })
    if (current.status === "PUBLISHED")
      await applySummaryDelta(tx, current, { remove: current.rating })
    return { reviewId: current.id, revision: current.revision + 1 }
  })
}

export type CustomerReviewAccount = StorefrontReviewAccount

type WaitingRow = {
  catalogItemId: string
  itemName: string
  optionName: string
  orderRef: string
  fulfilledAt: Date
}

/** Completed shop or WhatsApp orders matched by the account's verified phone or email (D1). */
async function shopWaiting(
  db: DbClient,
  input: { tenantId: string; customerId: string },
  since: Date,
): Promise<WaitingRow[]> {
  const customer = await db.storefrontCustomer.findFirst({
    where: { id: input.customerId, tenantId: input.tenantId },
    select: { phoneE164: true, emailNormalized: true },
  })
  const phones = reviewPhoneCandidates(customer?.phoneE164)
  const email = customer?.emailNormalized ?? null
  if (!phones.length && !email) return []
  return db.$queryRaw<WaitingRow[]>`
    SELECT DISTINCT ON (o."catalogItemId") o."catalogItemId", ci."name" AS "itemName",
      o."name" AS "optionName", co."orderNumber" AS "orderRef",
      co."completedAt" AS "fulfilledAt"
    FROM "CommercialOrder" co
    JOIN "CommercialOrderLine" col ON col."orderId" = co."id"
    JOIN "SellableOffering" o ON o."id" = col."offeringId"
    JOIN "CatalogItem" ci ON ci."id" = o."catalogItemId" AND ci."tenantId" = co."tenantId"
    LEFT JOIN "Customer" c ON c."tenantId" = co."tenantId" AND c."id" = co."customerId"
    WHERE co."tenantId" = ${input.tenantId}
      AND co."status" = 'COMPLETED'
      AND co."completedAt" >= ${since}
      AND ci."status" = 'ACTIVE' AND ci."kind" = 'PRODUCT'
      AND (
        regexp_replace(COALESCE(co."customerPhone", ''), '[^0-9+]', '', 'g') IN (${Prisma.join(phones.length ? phones : ["-"])})
        OR c."normalizedPhone" IN (${Prisma.join(phones.length ? phones : ["-"])})
        OR lower(trim(COALESCE(co."customerEmail", ''))) = ${email ?? "-"}
        OR c."normalizedEmail" = ${email ?? "-"}
      )
      AND (SELECT COALESCE(SUM(pr."quantity"), 0) FROM "ProductReturn" pr
           WHERE pr."orderLineId" = col."id") < col."quantity"
      AND NOT EXISTS (
        SELECT 1 FROM "ProductReview" r
        WHERE r."tenantId" = co."tenantId" AND r."catalogItemId" = o."catalogItemId"
          AND r."customerId" = ${input.customerId} AND r."status" <> 'REMOVED_BY_CUSTOMER')
    ORDER BY o."catalogItemId", co."completedAt" DESC
    LIMIT 20`
}

/** Account page: "Your reviews" and "Waiting for your review" (online and shop purchases). */
export async function getCustomerReviewAccount(
  db: DbClient,
  input: { tenantId: string; customerId: string; now?: Date },
): Promise<CustomerReviewAccount> {
  const since = new Date(
    (input.now ?? new Date()).getTime() - REVIEW_WINDOW_DAYS * DAY_MS,
  )
  const [reviews, online, shop] = await Promise.all([
    db.productReview.findMany({
      where: {
        tenantId: input.tenantId,
        customerId: input.customerId,
        status: { not: "REMOVED_BY_CUSTOMER" },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        catalogItemId: true,
        rating: true,
        title: true,
        body: true,
        revision: true,
        createdAt: true,
        status: true,
        hiddenReason: true,
        hiddenNote: true,
        merchantReply: true,
        catalogItem: { select: { name: true } },
      },
    }),
    db.$queryRaw<
      {
        catalogItemId: string
        itemName: string
        optionName: string
        orderRef: string
        fulfilledAt: Date
      }[]
    >`
      SELECT DISTINCT ON (l."catalogItemId") l."catalogItemId", ci."name" AS "itemName",
        l."optionName", r."reference" AS "orderRef",
        COALESCE(r."readyAt", co."completedAt") AS "fulfilledAt"
      FROM "StorefrontOrderRequest" r
      JOIN "StorefrontOrderRequestLine" l ON l."requestId" = r."id"
      JOIN "CatalogItem" ci ON ci."id" = l."catalogItemId" AND ci."tenantId" = r."tenantId"
      LEFT JOIN "CommercialOrder" co ON co."id" = r."confirmedOrderId"
      WHERE r."tenantId" = ${input.tenantId}
        AND r."customerId" = ${input.customerId}
        AND r."status" = 'CONFIRMED' AND r."cancelledAt" IS NULL
        AND (co."id" IS NULL OR co."status" NOT IN ('CANCELLED', 'REFUNDED'))
        AND (r."readyAt" IS NOT NULL OR co."status" = 'COMPLETED')
        AND COALESCE(r."readyAt", co."completedAt") >= ${since}
        AND ci."status" = 'ACTIVE'
        AND NOT EXISTS (
          SELECT 1 FROM "ProductReview" pr
          WHERE pr."tenantId" = r."tenantId" AND pr."catalogItemId" = l."catalogItemId"
            AND pr."customerId" = r."customerId" AND pr."status" <> 'REMOVED_BY_CUSTOMER')
      ORDER BY l."catalogItemId", "fulfilledAt" DESC
      LIMIT 20`,
    shopWaiting(db, input, since),
  ])
  // One row per product: the most recent purchase, online or in the shop.
  const waiting = [
    ...new Map(
      [...online, ...shop]
        .sort((a, b) => a.fulfilledAt.getTime() - b.fulfilledAt.getTime())
        .map((row) => [row.catalogItemId, row]),
    ).values(),
  ].slice(0, 20)
  return {
    reviews: reviews.map((row) => ({
      id: row.id,
      catalogItemId: row.catalogItemId,
      itemName: row.catalogItem.name,
      rating: row.rating,
      title: row.title,
      body: row.body,
      revision: row.revision,
      createdAt: row.createdAt.toISOString(),
      hidden:
        row.status === "HIDDEN" && row.hiddenReason
          ? { reason: row.hiddenReason, note: row.hiddenNote }
          : null,
      reply: Boolean(row.merchantReply),
    })),
    waiting: waiting
      .sort((a, b) => b.fulfilledAt.getTime() - a.fulfilledAt.getTime())
      .map((row) => ({ ...row, fulfilledAt: row.fulfilledAt.toISOString() })),
  }
}

/* ------------------------------------------------------- business (merchant) */

export type MerchantReviewFilter = "to_answer" | "hidden" | "all"

/** 1–2 stars, published, no reply yet. */
const toAnswerWhere = {
  status: "PUBLISHED",
  rating: { lte: 2 },
  merchantReply: null,
} as const

function merchantFilterWhere(filter: MerchantReviewFilter) {
  if (filter === "to_answer") return toAnswerWhere
  if (filter === "hidden") return { status: "HIDDEN" as const }
  return {
    status: { in: ["PUBLISHED", "HIDDEN"] as ("PUBLISHED" | "HIDDEN")[] },
  }
}

const merchantListSelect = {
  id: true,
  catalogItemId: true,
  rating: true,
  title: true,
  body: true,
  optionName: true,
  status: true,
  hiddenReason: true,
  merchantReply: true,
  createdAt: true,
  revision: true,
  customer: { select: { displayName: true } },
  catalogItem: { select: { name: true, imageUrl: true } },
} as const

export type MerchantReviewListItem = {
  id: string
  catalogItemId: string
  itemName: string
  itemImageUrl: string | null
  rating: number
  title: string | null
  excerpt: string | null
  reviewer: string
  optionName: string
  hidden: boolean
  hiddenReason: ProductReviewHideReason | null
  replied: boolean
  toAnswer: boolean
  createdAt: string
}

/** Reviews page (all products) and the item's Reviews tab (catalogItemId set). */
export async function listMerchantProductReviews(
  db: DbClient,
  input: {
    tenantId: string
    filter?: MerchantReviewFilter
    catalogItemId?: string | null
    stars?: number | null
    cursor?: string | null
    limit?: number
  },
) {
  const filter = input.filter ?? "all"
  const limit = Math.min(Math.max(input.limit ?? 25, 1), 50)
  const scope = {
    tenantId: input.tenantId,
    ...(input.catalogItemId ? { catalogItemId: input.catalogItemId } : {}),
  }
  const stars =
    input.stars && input.stars >= 1 && input.stars <= 5 ? input.stars : null
  const [rows, toAnswer, hidden, all] = await Promise.all([
    db.productReview.findMany({
      where: {
        ...scope,
        ...merchantFilterWhere(filter),
        ...(stars ? { rating: stars } : {}),
        ...afterCursor(decodeCursor(input.cursor)),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      select: merchantListSelect,
    }),
    db.productReview.count({ where: { ...scope, ...toAnswerWhere } }),
    db.productReview.count({ where: { ...scope, status: "HIDDEN" } }),
    db.productReview.count({
      where: { ...scope, status: { in: ["PUBLISHED", "HIDDEN"] } },
    }),
  ])
  const page = rows.slice(0, limit)
  const last = page[page.length - 1]
  return {
    counts: { toAnswer, hidden, all },
    reviews: page.map(
      (row): MerchantReviewListItem => ({
        id: row.id,
        catalogItemId: row.catalogItemId,
        itemName: row.catalogItem.name,
        itemImageUrl: row.catalogItem.imageUrl,
        rating: row.rating,
        title: row.title,
        excerpt: row.body ? row.body.slice(0, 160) : null,
        reviewer: reviewerDisplayName(row.customer.displayName),
        optionName: row.optionName,
        hidden: row.status === "HIDDEN",
        hiddenReason: row.hiddenReason,
        replied: Boolean(row.merchantReply),
        toAnswer:
          row.status === "PUBLISHED" && row.rating <= 2 && !row.merchantReply,
        createdAt: row.createdAt.toISOString(),
      }),
    ),
    nextCursor: rows.length > limit && last ? encodeCursor(last) : null,
  }
}

/** One review for the business's review sheet, with its order and history. */
export async function getMerchantProductReview(
  db: DbClient,
  input: { tenantId: string; reviewId: string },
) {
  const row = await db.productReview.findFirst({
    where: {
      id: input.reviewId,
      tenantId: input.tenantId,
      status: { in: ["PUBLISHED", "HIDDEN"] },
    },
    select: {
      ...merchantListSelect,
      source: true,
      storeId: true,
      sourceOrderRequestId: true,
      sourceCommercialOrderId: true,
      hiddenNote: true,
      hiddenAt: true,
      hiddenByUserId: true,
      merchantRepliedAt: true,
      merchantReplyByUserId: true,
      auditEvents: {
        orderBy: { createdAt: "desc" },
        take: 20,
        select: {
          action: true,
          actorUserId: true,
          actorCustomerId: true,
          hiddenReason: true,
          createdAt: true,
        },
      },
    },
  })
  if (!row) return null
  const [request, order] = await Promise.all([
    row.sourceOrderRequestId
      ? db.storefrontOrderRequest.findFirst({
          where: { id: row.sourceOrderRequestId, tenantId: input.tenantId },
          select: { reference: true },
        })
      : null,
    row.sourceCommercialOrderId
      ? db.commercialOrder.findFirst({
          where: { id: row.sourceCommercialOrderId, tenantId: input.tenantId },
          select: { id: true, orderNumber: true, completedAt: true },
        })
      : null,
  ])
  const userIds = [
    ...new Set(
      [
        row.hiddenByUserId,
        row.merchantReplyByUserId,
        ...row.auditEvents.map((event) => event.actorUserId),
      ].filter((id): id is string => Boolean(id)),
    ),
  ]
  const users = userIds.length
    ? await db.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, name: true },
      })
    : []
  const userName = (id: string | null) =>
    (id && users.find((user) => user.id === id)?.name) || null
  return {
    id: row.id,
    revision: row.revision,
    catalogItemId: row.catalogItemId,
    itemName: row.catalogItem.name,
    itemImageUrl: row.catalogItem.imageUrl,
    rating: row.rating,
    title: row.title,
    body: row.body,
    reviewer: reviewerDisplayName(row.customer.displayName),
    optionName: row.optionName,
    createdAt: row.createdAt.toISOString(),
    source: row.source,
    order: {
      reference: request?.reference ?? order?.orderNumber ?? null,
      orderId: order?.id ?? null,
    },
    hidden:
      row.status === "HIDDEN" && row.hiddenReason
        ? {
            reason: row.hiddenReason,
            note: row.hiddenNote,
            at: row.hiddenAt?.toISOString() ?? null,
            by: userName(row.hiddenByUserId),
          }
        : null,
    reply:
      row.merchantReply && row.merchantRepliedAt
        ? {
            text: row.merchantReply,
            at: row.merchantRepliedAt.toISOString(),
            by: userName(row.merchantReplyByUserId),
          }
        : null,
    toAnswer:
      row.status === "PUBLISHED" && row.rating <= 2 && !row.merchantReply,
    history: row.auditEvents.map((event) => ({
      action: event.action,
      by: event.actorUserId ? userName(event.actorUserId) : "Buyer",
      hiddenReason: event.hiddenReason,
      at: event.createdAt.toISOString(),
    })),
  }
}

/** Catalog item Reviews section/tab: summary, average by option, latest reviews. */
export async function getMerchantItemReviewSummary(
  db: DbClient,
  input: { tenantId: string; catalogItemId: string },
) {
  const key = { tenantId: input.tenantId, catalogItemId: input.catalogItemId }
  const [summary, options, list] = await Promise.all([
    db.productReviewSummary.findUnique({
      where: { tenantId_catalogItemId: key },
      select: summarySelect,
    }),
    optionAverages(db, key),
    listMerchantProductReviews(db, { ...key, filter: "all", limit: 3 }),
  ])
  const lowest =
    options.length > 1
      ? options.reduce((low, row) => (row.average < low.average ? row : low))
      : null
  return {
    summary: summaryView(summary),
    options: options.map((row) => ({
      ...row,
      lowest: lowest?.optionName === row.optionName,
    })),
    counts: list.counts,
    latest: list.reviews,
  }
}

/** Online store page row: "4.5 average from 57 · 2 low ratings to answer". */
export async function getMerchantReviewOverview(
  db: DbClient,
  input: { tenantId: string },
) {
  const [totals, toAnswer, hidden, items] = await Promise.all([
    db.productReviewSummary.aggregate({
      where: { tenantId: input.tenantId },
      _sum: { reviewCount: true, ratingSum: true },
    }),
    db.productReview.count({
      where: { tenantId: input.tenantId, ...toAnswerWhere },
    }),
    db.productReview.count({
      where: { tenantId: input.tenantId, status: "HIDDEN" },
    }),
    // Products with any review, for the Reviews page product filter.
    db.productReviewSummary.findMany({
      where: { tenantId: input.tenantId },
      orderBy: { reviewCount: "desc" },
      take: 100,
      select: {
        catalogItemId: true,
        reviewCount: true,
        catalogItem: { select: { name: true } },
      },
    }),
  ])
  const count = totals._sum.reviewCount ?? 0
  return {
    count,
    average: summaryAverage(totals._sum.ratingSum ?? 0, count),
    toAnswer,
    hidden,
    items: items.map((row) => ({
      catalogItemId: row.catalogItemId,
      name: row.catalogItem.name,
      count: row.reviewCount,
    })),
  }
}

async function loadForMerchant(
  db: DbClient,
  input: { tenantId: string; reviewId: string; expectedRevision: number },
) {
  const current = await db.productReview.findFirst({
    where: {
      id: input.reviewId,
      tenantId: input.tenantId,
      status: { in: ["PUBLISHED", "HIDDEN"] },
    },
    select: {
      id: true,
      tenantId: true,
      catalogItemId: true,
      status: true,
      rating: true,
      revision: true,
      merchantReply: true,
    },
  })
  if (!current) throw notFound()
  if (current.revision !== input.expectedRevision) throw stale()
  return current
}

/** One public reply per review; replying again edits it. */
export async function replyToProductReview(
  db: PrismaClient,
  input: { tenantId: string; actorUserId: string; reply: unknown },
) {
  const value = productReviewReplySchema.parse(input.reply)
  const current = await loadForMerchant(db, { ...input, ...value })
  return db.$transaction(async (tx) => {
    const updated = await tx.productReview.updateMany({
      where: { id: current.id, revision: current.revision },
      data: {
        merchantReply: value.reply,
        merchantReplyByUserId: input.actorUserId,
        merchantRepliedAt: new Date(),
        revision: { increment: 1 },
      },
    })
    if (updated.count !== 1) throw stale()
    await tx.productReviewAuditEvent.create({
      data: {
        tenantId: input.tenantId,
        reviewId: current.id,
        action: current.merchantReply ? "REPLY_EDITED" : "REPLIED",
        actorUserId: input.actorUserId,
        beforeHash: current.merchantReply
          ? sha256(current.merchantReply)
          : null,
        afterHash: sha256(value.reply),
      },
    })
    return { reviewId: current.id, revision: current.revision + 1 }
  })
}

export async function removeProductReviewReply(
  db: PrismaClient,
  input: { tenantId: string; actorUserId: string; review: unknown },
) {
  const value = productReviewRevisionSchema.parse(input.review)
  const current = await loadForMerchant(db, { ...input, ...value })
  if (!current.merchantReply)
    return { reviewId: current.id, revision: current.revision }
  return db.$transaction(async (tx) => {
    const updated = await tx.productReview.updateMany({
      where: { id: current.id, revision: current.revision },
      data: {
        merchantReply: null,
        merchantReplyByUserId: null,
        merchantRepliedAt: null,
        revision: { increment: 1 },
      },
    })
    if (updated.count !== 1) throw stale()
    await tx.productReviewAuditEvent.create({
      data: {
        tenantId: input.tenantId,
        reviewId: current.id,
        action: "REPLY_REMOVED",
        actorUserId: input.actorUserId,
        beforeHash: sha256(current.merchantReply as string),
      },
    })
    return { reviewId: current.id, revision: current.revision + 1 }
  })
}

/** Hide with a listed reason (decision D3). It leaves the public list and summary. */
export async function hideProductReview(
  db: PrismaClient,
  input: { tenantId: string; actorUserId: string; hide: unknown },
) {
  const value = productReviewHideSchema.parse(input.hide)
  const current = await loadForMerchant(db, { ...input, ...value })
  if (current.status === "HIDDEN")
    throw new ProductReviewError("INVALID", "This review is already hidden.")
  return db.$transaction(async (tx) => {
    const updated = await tx.productReview.updateMany({
      where: { id: current.id, revision: current.revision },
      data: {
        status: "HIDDEN",
        hiddenReason: value.reason,
        hiddenNote: value.note,
        hiddenByUserId: input.actorUserId,
        hiddenAt: new Date(),
        revision: { increment: 1 },
      },
    })
    if (updated.count !== 1) throw stale()
    await tx.productReviewAuditEvent.create({
      data: {
        tenantId: input.tenantId,
        reviewId: current.id,
        action: "HIDDEN",
        actorUserId: input.actorUserId,
        hiddenReason: value.reason,
      },
    })
    await applySummaryDelta(tx, current, { remove: current.rating })
    return { reviewId: current.id, revision: current.revision + 1 }
  })
}

/** Show on store again. */
export async function unhideProductReview(
  db: PrismaClient,
  input: { tenantId: string; actorUserId: string; review: unknown },
) {
  const value = productReviewRevisionSchema.parse(input.review)
  const current = await loadForMerchant(db, { ...input, ...value })
  if (current.status !== "HIDDEN")
    throw new ProductReviewError("INVALID", "This review is already showing.")
  return db.$transaction(async (tx) => {
    const updated = await tx.productReview.updateMany({
      where: { id: current.id, revision: current.revision },
      data: {
        status: "PUBLISHED",
        hiddenReason: null,
        hiddenNote: null,
        hiddenByUserId: null,
        hiddenAt: null,
        revision: { increment: 1 },
      },
    })
    if (updated.count !== 1) throw stale()
    await tx.productReviewAuditEvent.create({
      data: {
        tenantId: input.tenantId,
        reviewId: current.id,
        action: "UNHIDDEN",
        actorUserId: input.actorUserId,
      },
    })
    await applySummaryDelta(tx, current, { add: current.rating })
    return { reviewId: current.id, revision: current.revision + 1 }
  })
}

export type { ProductReviewStars }
