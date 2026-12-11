"use server"

import {
  customerSessionToken,
  receiptSecret,
  requestHost,
} from "@/lib/storefront-commerce"
import { prisma } from "@ewatrade/db"
import {
  PreorderError,
  StoreConversationError,
  cancelStorefrontPreorderBooking,
  createStorefrontPreorderBooking,
  getStorefrontCustomerSession,
  getStorefrontPreorderBooking,
  getStorefrontPreorderFacts,
} from "@ewatrade/db/queries"
import { ZodError } from "zod"

/**
 * Buyer preorder actions. Scope comes from the request Host; the booking page
 * is reached only with its private token (`/preorder/<token>`).
 */

type Failure = {
  ok: false
  /** PreorderError code, e.g. FULLY_BOOKED, PRICE_CHANGED, DEADLINE_PASSED. */
  code?: string
  message: string
  field?: string
  fields?: Record<string, string>
}

function failure(error: unknown): Failure {
  if (error instanceof PreorderError)
    return {
      ok: false,
      code: error.code,
      message: error.message,
      ...(error.field ? { field: error.field } : {}),
    }
  if (error instanceof ZodError) {
    const fields: Record<string, string> = {}
    for (const issue of error.issues) {
      const key = String(issue.path[0] ?? "form")
      fields[key] ??= issue.message
    }
    return { ok: false, message: "Check the highlighted details.", fields }
  }
  if (error instanceof StoreConversationError)
    return {
      ok: false,
      message: "Please remove links or unusual text and try again.",
    }
  console.error("storefront preorder action failed", error)
  return {
    ok: false,
    message: "Something went wrong. Your details are kept; try again.",
  }
}

/** Preorder facts for a product page (one entry per offered option). */
export async function readStorefrontPreorder(itemId: string) {
  try {
    if (typeof itemId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(itemId))
      return { ok: true as const, items: [] }
    const result = await getStorefrontPreorderFacts(prisma, {
      host: await requestHost(),
      itemId,
    })
    return { ok: true as const, items: result.items }
  } catch (error) {
    return failure(error)
  }
}

/** Books units; returns the private booking path. Safe to retry. */
export async function bookStorefrontPreorder(input: unknown) {
  try {
    const host = await requestHost()
    const session = await getStorefrontCustomerSession(prisma, {
      host,
      token: await customerSessionToken(),
    })
    const result = await createStorefrontPreorderBooking(prisma, input, {
      host,
      receiptSecret: receiptSecret(),
      customerId: session?.customer.id ?? null,
    })
    return {
      ok: true as const,
      reference: result.reference,
      status: result.status,
      holdExpiresAt: result.holdExpiresAt,
      bookingPath: `/preorder/${result.token}`,
    }
  } catch (error) {
    return failure(error)
  }
}

/** Private booking page data; null when the token is not this shop's. */
export async function readStorefrontPreorderBooking(token: string) {
  try {
    const booking = await getStorefrontPreorderBooking(prisma, {
      host: await requestHost(),
      token: String(token ?? ""),
    })
    return { ok: true as const, booking }
  } catch (error) {
    return failure(error)
  }
}

/** Buyer cancels a booking with nothing paid yet. */
export async function cancelStorefrontPreorder(
  token: string,
  request: unknown,
) {
  try {
    const result = await cancelStorefrontPreorderBooking(prisma, {
      host: await requestHost(),
      token: String(token ?? ""),
      request,
    })
    return { ok: true as const, ...result }
  } catch (error) {
    return failure(error)
  }
}
