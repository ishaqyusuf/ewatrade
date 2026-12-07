import type { DbClient } from "../types"
import { ShoppingError } from "./errors"
import { assertShoppingPhotoOwned } from "./photos"
import { getLatestShoppingPrices, presentShoppingPrice } from "./prices"

export const shoppingProductSelect = {
  id: true,
  barcode: true,
  name: true,
  photoId: true,
  clientProductId: true,
  createdAt: true,
} as const

export type ShoppingProductRecord = {
  id: string
  barcode: string | null
  name: string | null
  photoId: string | null
  clientProductId: string | null
  createdAt: Date
}

/** Scanner text, trimmed; inner spaces are not part of a barcode. */
export function normalizeShoppingBarcode(value: string) {
  const barcode = value.trim().replace(/\s+/g, "")
  if (!/^[\x21-\x7e]{1,128}$/.test(barcode))
    throw new ShoppingError("INVALID_INPUT", "This barcode can't be read.")
  return barcode
}

function normalizeName(value: string | null | undefined) {
  const name = value?.trim().replace(/\s+/g, " ") || null
  if (name && name.length > 160)
    throw new ShoppingError(
      "INVALID_INPUT",
      "Keep the name under 160 characters.",
    )
  return name
}

export async function findShoppingProductByBarcode(
  db: DbClient,
  input: { tenantId: string; barcode: string },
) {
  return db.shoppingProduct.findUnique({
    where: {
      tenantId_barcode: {
        tenantId: input.tenantId,
        barcode: normalizeShoppingBarcode(input.barcode),
      },
    },
    select: shoppingProductSelect,
  })
}

/** Scan lookup: the product (or null) and its latest price at this mall, with age. */
export async function lookupShoppingBarcode(
  db: DbClient,
  input: { tenantId: string; barcode: string; mallId: string },
  now = new Date(),
) {
  const product = await findShoppingProductByBarcode(db, input)
  if (!product) return { product: null, latestPrice: null }
  const prices = await getLatestShoppingPrices(db, {
    tenantId: input.tenantId,
    mallId: input.mallId,
    productIds: [product.id],
  })
  return {
    product,
    latestPrice: presentShoppingPrice(prices.get(product.id), now),
  }
}

/**
 * Duplicate guard: the same barcode (two shoppers, two taps) or the same
 * client product id always resolves to one product. `created` says which.
 */
export async function createShoppingProduct(
  db: DbClient,
  input: {
    tenantId: string
    barcode?: string | null
    name?: string | null
    photoId?: string | null
    clientProductId?: string | null
    actorUserId: string
  },
): Promise<{ product: ShoppingProductRecord; created: boolean }> {
  const barcode = input.barcode ? normalizeShoppingBarcode(input.barcode) : null
  const clientProductId = input.clientProductId?.trim() || null
  if (clientProductId && !/^[A-Za-z0-9_-]{8,64}$/.test(clientProductId))
    throw new ShoppingError("INVALID_INPUT", "Invalid client product id.")
  const photoId = input.photoId
    ? await assertShoppingPhotoOwned(db, {
        tenantId: input.tenantId,
        photoId: input.photoId,
        kind: "PRODUCT",
      })
    : null
  const [created] = await db.shoppingProduct.createManyAndReturn({
    data: [
      {
        tenantId: input.tenantId,
        barcode,
        name: normalizeName(input.name),
        photoId,
        clientProductId,
        createdByUserId: input.actorUserId,
      },
    ],
    skipDuplicates: true,
    select: shoppingProductSelect,
  })
  if (created) return { product: created, created: true }
  const existing =
    (clientProductId
      ? await db.shoppingProduct.findUnique({
          where: {
            tenantId_clientProductId: {
              tenantId: input.tenantId,
              clientProductId,
            },
          },
          select: shoppingProductSelect,
        })
      : null) ??
    (barcode
      ? await db.shoppingProduct.findUnique({
          where: { tenantId_barcode: { tenantId: input.tenantId, barcode } },
          select: shoppingProductSelect,
        })
      : null)
  if (!existing) throw new ShoppingError("NOT_FOUND", "Product not found.")
  // The loser of a race may carry the photo/name the winner lacked.
  if ((!existing.photoId && photoId) || (!existing.name && input.name)) {
    const filled = await db.shoppingProduct.update({
      where: { id: existing.id },
      data: {
        ...(!existing.photoId && photoId ? { photoId } : {}),
        ...(!existing.name && input.name
          ? { name: normalizeName(input.name) }
          : {}),
      },
      select: shoppingProductSelect,
    })
    return { product: filled, created: false }
  }
  return { product: existing, created: false }
}

/** Name and photo can be filled in later; the barcode never changes. */
export async function updateShoppingProduct(
  db: DbClient,
  input: {
    tenantId: string
    productId: string
    name?: string | null
    photoId?: string | null
  },
) {
  const photoId =
    input.photoId === undefined || input.photoId === null
      ? input.photoId
      : await assertShoppingPhotoOwned(db, {
          tenantId: input.tenantId,
          photoId: input.photoId,
          kind: "PRODUCT",
        })
  const changed = await db.shoppingProduct.updateMany({
    where: { id: input.productId, tenantId: input.tenantId },
    data: {
      ...(input.name !== undefined ? { name: normalizeName(input.name) } : {}),
      ...(photoId !== undefined ? { photoId } : {}),
    },
  })
  if (changed.count !== 1)
    throw new ShoppingError("NOT_FOUND", "Product not found.")
  return requireShoppingProduct(db, input)
}

export async function requireShoppingProduct(
  db: DbClient,
  input: { tenantId: string; productId: string },
) {
  const product = await db.shoppingProduct.findFirst({
    where: { id: input.productId, tenantId: input.tenantId },
    select: shoppingProductSelect,
  })
  if (!product) throw new ShoppingError("NOT_FOUND", "Product not found.")
  return product
}

/**
 * Offline price book for one mall: every product of the business (paged by
 * id) with its latest price at this mall, so known scans work without signal.
 */
export async function listShoppingMallCatalog(
  db: DbClient,
  input: { tenantId: string; mallId: string; cursor?: string; limit?: number },
  now = new Date(),
) {
  const take = Math.min(Math.max(input.limit ?? 1000, 1), 2000)
  const products = await db.shoppingProduct.findMany({
    where: {
      tenantId: input.tenantId,
      ...(input.cursor ? { id: { gt: input.cursor } } : {}),
    },
    orderBy: { id: "asc" },
    take: take + 1,
    select: shoppingProductSelect,
  })
  const page = products.slice(0, take)
  const prices = await getLatestShoppingPrices(db, {
    tenantId: input.tenantId,
    mallId: input.mallId,
    productIds: page.map((product) => product.id),
  })
  return {
    products: page.map((product) => ({
      ...product,
      latestPrice: presentShoppingPrice(prices.get(product.id), now),
    })),
    nextCursor: products.length > take ? (page.at(-1)?.id ?? null) : null,
  }
}

/** "Recent items at this mall": products put in carts here, newest first. */
export async function listRecentShoppingProductsAtMall(
  db: DbClient,
  input: {
    tenantId: string
    mallId: string
    withoutBarcodeOnly?: boolean
    limit?: number
  },
  now = new Date(),
) {
  const lines = await db.shoppingTripLine.findMany({
    where: {
      tenantId: input.tenantId,
      trip: { mallId: input.mallId, tenantId: input.tenantId },
      ...(input.withoutBarcodeOnly ? { product: { barcode: null } } : {}),
    },
    orderBy: { createdAt: "desc" },
    distinct: ["productId"],
    take: Math.min(Math.max(input.limit ?? 30, 1), 100),
    select: {
      createdAt: true,
      product: { select: shoppingProductSelect },
    },
  })
  const prices = await getLatestShoppingPrices(db, {
    tenantId: input.tenantId,
    mallId: input.mallId,
    productIds: lines.map((line) => line.product.id),
  })
  return lines.map((line) => ({
    ...line.product,
    lastAddedAt: line.createdAt,
    latestPrice: presentShoppingPrice(prices.get(line.product.id), now),
  }))
}
