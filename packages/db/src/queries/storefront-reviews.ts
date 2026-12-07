import type {
  StorefrontProductReviews,
  StorefrontReviewAccount,
} from "@ewatrade/storefront-contracts/reviews"
import type { PrismaClient } from "../../generated/prisma/client"
import {
  ProductReviewError,
  deleteOwnProductReview,
  getCustomerReviewAccount,
  getOwnProductReviewState,
  listPublicProductReviews,
  submitProductReview,
} from "./product-reviews"
import { publicCatalogItemWhere } from "./public-storefront"
import { resolveStorefrontCustomerScope } from "./storefront-customer-scope"
import { getStorefrontCustomerSession } from "./storefront-customers"
import type { DbClient } from "./types"

/**
 * Storefront side of product reviews (RV-02/RV-03). The business comes only from
 * the request host, the customer only from the session cookie, and the item must
 * be one this store shows publicly. Reviews switched off in Studio read as not found.
 */
type HostInput = { host: string; token: string | null | undefined }

const id = /^[A-Za-z0-9_-]{1,128}$/

async function reviewScope(db: DbClient, input: HostInput) {
  const scope = await resolveStorefrontCustomerScope(db, input.host)
  if (!scope?.reviews.enabled)
    throw new ProductReviewError("NOT_FOUND", "Reviews aren't available here.")
  return scope
}

type Scope = Awaited<ReturnType<typeof reviewScope>>

async function customerFor(db: DbClient, input: HostInput, scope: Scope) {
  const session = await getStorefrontCustomerSession(
    db,
    input,
    async () => scope,
  )
  return session?.customer.id ?? null
}

async function assertPublicProduct(
  db: DbClient,
  scope: Scope,
  catalogItemId: unknown,
) {
  if (typeof catalogItemId !== "string" || !id.test(catalogItemId))
    throw new ProductReviewError("NOT_FOUND", "This product isn't available.")
  const item = await db.catalogItem.findFirst({
    where: {
      ...publicCatalogItemWhere(scope.tenantId, scope.storeId),
      id: catalogItemId,
      kind: "PRODUCT",
    },
    select: { id: true },
  })
  if (!item)
    throw new ProductReviewError("NOT_FOUND", "This product isn't available.")
  return item.id
}

function signedOut(): never {
  throw new ProductReviewError("NOT_ELIGIBLE", "Log in to review this.")
}

/** Product page: one page of published reviews, plus the customer's own state on the first page. */
export async function loadStorefrontProductReviews(
  db: DbClient,
  input: HostInput & {
    catalogItemId: unknown
    optionName?: unknown
    stars?: unknown
    cursor?: unknown
  },
): Promise<StorefrontProductReviews> {
  const scope = await reviewScope(db, input)
  const catalogItemId = await assertPublicProduct(
    db,
    scope,
    input.catalogItemId,
  )
  const firstPage = typeof input.cursor !== "string" || !input.cursor
  const [page, customerId] = await Promise.all([
    listPublicProductReviews(db, {
      tenantId: scope.tenantId,
      catalogItemId,
      optionName:
        typeof input.optionName === "string"
          ? input.optionName.slice(0, 120)
          : null,
      stars: typeof input.stars === "number" ? input.stars : null,
      cursor: firstPage ? null : String(input.cursor).slice(0, 120),
    }),
    firstPage ? customerFor(db, input, scope) : Promise.resolve(null),
  ])
  const own = firstPage
    ? await getOwnProductReviewState(db, {
        tenantId: scope.tenantId,
        customerId,
        catalogItemId,
      })
    : ({ kind: "signed-out" } as const)
  return { page, own }
}

export async function saveStorefrontProductReview(
  db: PrismaClient,
  input: HostInput & { review: unknown },
) {
  const scope = await reviewScope(db, input)
  const customerId = await customerFor(db, input, scope)
  if (!customerId) signedOut()
  await assertPublicProduct(
    db,
    scope,
    (input.review as { catalogItemId?: unknown } | null)?.catalogItemId,
  )
  const saved = await submitProductReview(db, {
    tenantId: scope.tenantId,
    customerId,
    review: input.review,
  })
  return { reviewId: saved.reviewId, revision: saved.revision }
}

export async function deleteStorefrontProductReview(
  db: PrismaClient,
  input: HostInput & { review: unknown },
) {
  const scope = await reviewScope(db, input)
  const customerId = await customerFor(db, input, scope)
  if (!customerId) signedOut()
  await deleteOwnProductReview(db, {
    tenantId: scope.tenantId,
    customerId,
    review: input.review,
  })
}

/** Account page lists; null when reviews are off or nobody is signed in. */
export async function loadStorefrontReviewAccount(
  db: DbClient,
  input: HostInput,
): Promise<StorefrontReviewAccount | null> {
  const scope = await resolveStorefrontCustomerScope(db, input.host)
  if (!scope?.reviews.enabled) return null
  const customerId = await customerFor(db, input, scope)
  if (!customerId) return null
  return getCustomerReviewAccount(db, {
    tenantId: scope.tenantId,
    customerId,
  })
}
