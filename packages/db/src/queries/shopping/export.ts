import type { DbClient } from "../types"

/** RFC 4180 field; also defuses spreadsheet formulas (=, +, -, @ at the start). */
export function csvField(value: string | number | null | undefined) {
  if (value === null || value === undefined) return ""
  let text = String(value)
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv(
  header: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>,
) {
  return `${[header, ...rows].map((row) => row.map(csvField).join(",")).join("\r\n")}\r\n`
}

function major(minor: number) {
  return (minor / 100).toFixed(2)
}

const MAX_ROWS = 50_000

/** Backup of what the runner has learned: one row per product. */
export async function exportShoppingProductsCsv(
  db: DbClient,
  input: { tenantId: string },
) {
  const products = await db.shoppingProduct.findMany({
    where: { tenantId: input.tenantId },
    orderBy: { createdAt: "asc" },
    take: MAX_ROWS,
    select: {
      id: true,
      barcode: true,
      name: true,
      photoId: true,
      createdAt: true,
      _count: { select: { prices: true } },
    },
  })
  return toCsv(
    ["product_id", "barcode", "name", "has_photo", "price_count", "created_at"],
    products.map((product) => [
      product.id,
      product.barcode,
      product.name,
      product.photoId ? "yes" : "no",
      product._count.prices,
      product.createdAt.toISOString(),
    ]),
  )
}

/** Full price history (append-only), newest first. */
export async function exportShoppingPricesCsv(
  db: DbClient,
  input: { tenantId: string; mallId?: string },
) {
  const prices = await db.shoppingPrice.findMany({
    where: {
      tenantId: input.tenantId,
      ...(input.mallId ? { mallId: input.mallId } : {}),
    },
    orderBy: [{ observedAt: "desc" }, { createdAt: "desc" }],
    take: MAX_ROWS,
    select: {
      priceMinor: true,
      currencyCode: true,
      source: true,
      observedAt: true,
      tripId: true,
      mall: { select: { id: true, name: true } },
      product: { select: { id: true, barcode: true, name: true } },
    },
  })
  return toCsv(
    [
      "observed_at",
      "mall_id",
      "mall",
      "product_id",
      "barcode",
      "product",
      "price",
      "price_minor",
      "currency",
      "source",
      "trip_id",
    ],
    prices.map((price) => [
      price.observedAt.toISOString(),
      price.mall.id,
      price.mall.name,
      price.product.id,
      price.product.barcode,
      price.product.name,
      major(price.priceMinor),
      price.priceMinor,
      price.currencyCode,
      price.source,
      price.tripId,
    ]),
  )
}
