import type { ShoppingPriceSource } from "../../../generated/prisma/client"
import type { DbClient } from "../types"
import { ShoppingError } from "./errors"
import { describeShoppingPriceAge } from "./money"

export type ShoppingPriceRecord = {
  id: string
  mallId: string
  productId: string
  priceMinor: number
  currencyCode: string
  source: ShoppingPriceSource
  observedAt: Date
  tripId: string | null
}

const priceSelect = {
  id: true,
  mallId: true,
  productId: true,
  priceMinor: true,
  currencyCode: true,
  source: true,
  observedAt: true,
  tripId: true,
} as const

export function assertShoppingPriceMinor(value: number) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 10_000_000_000)
    throw new ShoppingError(
      "INVALID_INPUT",
      "Enter a price as a whole number of minor units.",
    )
  return value
}

/**
 * Append-only: this module never updates or deletes a price row. The current
 * price at a mall is the newest observation.
 */
export async function recordShoppingPrice(
  db: DbClient,
  input: {
    tenantId: string
    mallId: string
    productId: string
    priceMinor: number
    currencyCode: string
    source: ShoppingPriceSource
    actorUserId: string
    observedAt?: Date
    tripId?: string | null
    tripLineId?: string | null
  },
): Promise<ShoppingPriceRecord> {
  return db.shoppingPrice.create({
    data: {
      tenantId: input.tenantId,
      mallId: input.mallId,
      productId: input.productId,
      priceMinor: assertShoppingPriceMinor(input.priceMinor),
      currencyCode: input.currencyCode,
      source: input.source,
      observedAt: input.observedAt ?? new Date(),
      recordedByUserId: input.actorUserId,
      tripId: input.tripId ?? null,
      tripLineId: input.tripLineId ?? null,
    },
    select: priceSelect,
  })
}

/** Latest price per product at one mall (newest observation, then newest row). */
export async function getLatestShoppingPrices(
  db: DbClient,
  input: { tenantId: string; mallId: string; productIds?: readonly string[] },
): Promise<Map<string, ShoppingPriceRecord>> {
  if (input.productIds && input.productIds.length === 0) return new Map()
  const rows = await db.shoppingPrice.findMany({
    where: {
      tenantId: input.tenantId,
      mallId: input.mallId,
      ...(input.productIds ? { productId: { in: [...input.productIds] } } : {}),
    },
    orderBy: [
      { productId: "asc" },
      { observedAt: "desc" },
      { createdAt: "desc" },
    ],
    distinct: ["productId"],
    select: priceSelect,
  })
  return new Map(rows.map((row) => [row.productId, row]))
}

/** Public shape of a remembered price: amount plus its age ("2 weeks ago", "may have changed"). */
export function presentShoppingPrice(
  price: ShoppingPriceRecord | null | undefined,
  now = new Date(),
) {
  if (!price) return null
  return {
    priceMinor: price.priceMinor,
    currencyCode: price.currencyCode,
    source: price.source,
    observedAt: price.observedAt,
    ...describeShoppingPriceAge(price.observedAt, now),
  }
}

export async function listShoppingPriceHistory(
  db: DbClient,
  input: {
    tenantId: string
    productId: string
    mallId?: string
    limit?: number
  },
) {
  return db.shoppingPrice.findMany({
    where: {
      tenantId: input.tenantId,
      productId: input.productId,
      ...(input.mallId ? { mallId: input.mallId } : {}),
    },
    orderBy: [{ observedAt: "desc" }, { createdAt: "desc" }],
    take: Math.min(Math.max(input.limit ?? 50, 1), 200),
    select: { ...priceSelect, mall: { select: { name: true } } },
  })
}
