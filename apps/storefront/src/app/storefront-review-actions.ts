"use server"

import { customerSessionToken, requestHost } from "@/lib/storefront-commerce"
import { prisma } from "@ewatrade/db"
import {
  ProductReviewError,
  deleteStorefrontProductReview,
  loadStorefrontProductReviews,
  loadStorefrontReviewAccount,
  saveStorefrontProductReview,
} from "@ewatrade/db/queries"
import { ZodError } from "zod"

/**
 * Product reviews for the storefront commerce adapter (RV-02/RV-03). Each action
 * re-derives the business from the host and the customer from the session cookie;
 * the client only names the product and the review it is editing.
 */
type Failure = {
  ok: false
  message: string
  fields?: Record<string, string>
}

function failure(error: unknown): Failure {
  if (error instanceof ProductReviewError)
    return {
      ok: false,
      message:
        error.code === "STALE"
          ? "Your review changed in another window. Reload the page and try again."
          : error.message,
    }
  if (error instanceof ZodError) {
    const fields: Record<string, string> = {}
    for (const issue of error.issues) {
      const key = String(issue.path[0] ?? "form")
      fields[key] ??= issue.message
    }
    return { ok: false, message: "Check the highlighted details.", fields }
  }
  console.error("storefront review action failed", error)
  return { ok: false, message: "Something went wrong. Try again." }
}

async function hostInput() {
  return { host: await requestHost(), token: await customerSessionToken() }
}

export async function loadStorefrontReviews(input: {
  catalogItemId: string
  optionName?: string | null
  stars?: number | null
  cursor?: string | null
}) {
  try {
    const loaded = await loadStorefrontProductReviews(prisma, {
      ...(await hostInput()),
      catalogItemId: input?.catalogItemId,
      optionName: input?.optionName,
      stars: input?.stars,
      cursor: input?.cursor,
    })
    return { ok: true as const, ...loaded }
  } catch (error) {
    return failure(error)
  }
}

export async function saveStorefrontReview(review: unknown) {
  try {
    const saved = await saveStorefrontProductReview(prisma, {
      ...(await hostInput()),
      review,
    })
    return { ok: true as const, ...saved }
  } catch (error) {
    return failure(error)
  }
}

export async function removeStorefrontReview(review: {
  reviewId: string
  expectedRevision: number
}) {
  try {
    await deleteStorefrontProductReview(prisma, {
      ...(await hostInput()),
      review,
    })
    return { ok: true as const }
  } catch (error) {
    return failure(error)
  }
}

export async function loadStorefrontReviewAccountAction() {
  try {
    const account = await loadStorefrontReviewAccount(prisma, await hostInput())
    return account
      ? { ok: true as const, account }
      : { ok: false as const, message: "Log in to see your reviews." }
  } catch (error) {
    return failure(error)
  }
}
