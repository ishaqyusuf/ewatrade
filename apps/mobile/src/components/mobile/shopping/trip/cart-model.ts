/**
 * Shopping trip cart, held on the phone (plan Key decision 6). Pure: local
 * line commands, totals with missing prices, price age and what a scanned
 * barcode means. Amounts are integer minor units.
 */

export type ShoppingLinePriceSource = "KNOWN" | "SHELF" | "MISSING" | "RECEIPT"

export type LatestPrice = {
  priceMinor: number
  /** ISO time the price was seen; age is worked out when shown. */
  observedAt: string
  source: string
}

/** A product as the phone knows it: from the server, or made here offline. */
export type LocalProduct = {
  productId: string | null
  clientProductId: string | null
  barcode: string | null
  name: string | null
  /** Server photo (may still be uploading). */
  photoId: string | null
  /** Photo taken on this phone, shown until the server copy is ready. */
  localPhotoId: string | null
}

export type LocalLine = {
  clientLineId: string
  product: LocalProduct
  quantity: number
  unitPriceMinor: number | null
  priceSource: ShoppingLinePriceSource
  removed: boolean
  /** Newest lines show first. */
  addedAt: number
}

/** The wire command, with a local photo reference instead of a server photo id. */
export type LocalLineCommand =
  | {
      kind: "add"
      commandId: string
      clientLineId: string
      quantity: number
      productId?: string
      newProduct?: {
        clientProductId: string
        barcode?: string | null
        name?: string | null
        localPhotoId?: string | null
      }
      shelfPriceMinor?: number | null
    }
  | { kind: "increment"; commandId: string; clientLineId: string; by: number }
  | {
      kind: "setQuantity"
      commandId: string
      clientLineId: string
      quantity: number
    }
  | {
      kind: "setPrice"
      commandId: string
      clientLineId: string
      shelfPriceMinor: number | null
    }
  | { kind: "remove"; commandId: string; clientLineId: string }
  | { kind: "restore"; commandId: string; clientLineId: string }

export const SHOPPING_PRICE_STALE_DAYS = 60
const DAY_MS = 24 * 60 * 60_000
const MAX_QUANTITY = 10_000

/** Stable identity for "same product": server id, else the offline client id, else the barcode. */
export function productKey(product: LocalProduct) {
  if (product.productId) return `p:${product.productId}`
  if (product.clientProductId) return `c:${product.clientProductId}`
  return product.barcode ? `b:${product.barcode}` : null
}

export function sameProduct(a: LocalProduct, b: LocalProduct) {
  if (a.productId && b.productId) return a.productId === b.productId
  if (a.clientProductId && b.clientProductId)
    return a.clientProductId === b.clientProductId
  return Boolean(a.barcode && b.barcode && a.barcode === b.barcode)
}

export function activeLines(lines: readonly LocalLine[]) {
  return lines.filter((line) => !line.removed)
}

/** The cart line already holding this product, so a repeat scan adds to it. */
export function findCartLine(
  lines: readonly LocalLine[],
  product: LocalProduct,
) {
  return lines.find(
    (line) => !line.removed && sameProduct(line.product, product),
  )
}

function clampQuantity(value: number) {
  return Math.min(MAX_QUANTITY, Math.max(1, Math.round(value)))
}

/**
 * Applies a command the same way the server will, so the cart is right
 * before it syncs. `add` needs the product and the price the phone knows.
 */
export function applyLocalCommand(
  lines: readonly LocalLine[],
  command: LocalLineCommand,
  context: {
    now: number
    product?: LocalProduct
    knownPriceMinor?: number | null
  },
): LocalLine[] {
  const index = lines.findIndex(
    (line) => line.clientLineId === command.clientLineId,
  )
  const replace = (line: LocalLine) =>
    lines.map((current, at) => (at === index ? line : current))
  switch (command.kind) {
    case "add": {
      const product = context.product
      if (!product) return [...lines]
      const existing = index >= 0 ? lines[index] : findCartLine(lines, product)
      const shelf =
        command.shelfPriceMinor === undefined ||
        command.shelfPriceMinor === null
          ? null
          : command.shelfPriceMinor
      const price: Pick<LocalLine, "unitPriceMinor" | "priceSource"> =
        shelf !== null
          ? { unitPriceMinor: shelf, priceSource: "SHELF" }
          : existing && existing.unitPriceMinor !== null
            ? {
                unitPriceMinor: existing.unitPriceMinor,
                priceSource: existing.priceSource,
              }
            : context.knownPriceMinor !== undefined &&
                context.knownPriceMinor !== null
              ? {
                  unitPriceMinor: context.knownPriceMinor,
                  priceSource: "KNOWN",
                }
              : { unitPriceMinor: null, priceSource: "MISSING" }
      if (existing)
        return lines.map((line) =>
          line === existing
            ? {
                ...line,
                ...price,
                product: mergeProduct(line.product, product),
                quantity: clampQuantity(
                  (line.removed ? 0 : line.quantity) + command.quantity,
                ),
                removed: false,
              }
            : line,
        )
      return [
        ...lines,
        {
          clientLineId: command.clientLineId,
          product,
          quantity: clampQuantity(command.quantity),
          ...price,
          removed: false,
          addedAt: context.now,
        },
      ]
    }
    case "increment": {
      if (index < 0) return [...lines]
      const line = lines[index]
      return replace({
        ...line,
        quantity: clampQuantity(
          (line.removed ? 0 : line.quantity) + command.by,
        ),
        removed: false,
      })
    }
    case "setQuantity":
      return index < 0
        ? [...lines]
        : replace({
            ...lines[index],
            quantity: clampQuantity(command.quantity),
          })
    case "setPrice":
      return index < 0
        ? [...lines]
        : replace({
            ...lines[index],
            unitPriceMinor: command.shelfPriceMinor,
            priceSource: command.shelfPriceMinor === null ? "MISSING" : "SHELF",
          })
    case "remove":
    case "restore":
      return index < 0
        ? [...lines]
        : replace({ ...lines[index], removed: command.kind === "remove" })
  }
}

/** Keeps what the phone already knew (a local photo) when the server answers. */
export function mergeProduct(
  local: LocalProduct,
  server: LocalProduct,
): LocalProduct {
  return {
    productId: server.productId ?? local.productId,
    clientProductId: server.clientProductId ?? local.clientProductId,
    barcode: server.barcode ?? local.barcode,
    name: server.name ?? local.name,
    photoId: server.photoId ?? local.photoId,
    localPhotoId: local.localPhotoId ?? server.localPhotoId,
  }
}

export type CartSummary = {
  lineCount: number
  itemCount: number
  /** Priced lines only; stale prices still count. */
  pricedTotalMinor: number
  missingPriceLineCount: number
}

/** Same rules as the server's summary: removed lines never count. */
export function summarizeCart(lines: readonly LocalLine[]): CartSummary {
  let lineCount = 0
  let itemCount = 0
  let pricedTotalMinor = 0
  let missingPriceLineCount = 0
  for (const line of lines) {
    if (line.removed) continue
    lineCount += 1
    itemCount += line.quantity
    if (line.unitPriceMinor === null) missingPriceLineCount += 1
    else pricedTotalMinor += line.quantity * line.unitPriceMinor
  }
  return { lineCount, itemCount, pricedTotalMinor, missingPriceLineCount }
}

export function lineTotalMinor(
  line: Pick<LocalLine, "quantity" | "unitPriceMinor">,
) {
  return line.unitPriceMinor === null
    ? null
    : line.unitPriceMinor * line.quantity
}

/** The line under the cart total. */
export function missingPriceText(summary: CartSummary) {
  if (!summary.lineCount) return "Nothing in the cart yet"
  const missing = summary.missingPriceLineCount
  if (!missing) return "Every item has a price"
  return `+ ${missing} item${missing === 1 ? "" : "s"} without price`
}

export function productName(product: Pick<LocalProduct, "name">) {
  return product.name?.trim() || "Unnamed item"
}

/** "₦6,850" for whole amounts, "₦6,850.50" otherwise. */
export function formatShoppingMinor(valueMinor: number, currencyCode: string) {
  const symbol = currencySymbol(currencyCode)
  const negative = valueMinor < 0
  const absolute = Math.abs(Math.round(valueMinor))
  const whole = Math.floor(absolute / 100)
  const cents = absolute % 100
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  return `${negative ? "-" : ""}${symbol}${grouped}${cents ? `.${String(cents).padStart(2, "0")}` : ""}`
}

const SYMBOLS: Record<string, string> = {
  NGN: "₦",
  USD: "$",
  GBP: "£",
  EUR: "€",
  GHS: "GH₵",
  KES: "KSh",
  ZAR: "R",
}
function currencySymbol(code: string) {
  const upper = code.trim().toUpperCase()
  return SYMBOLS[upper] ?? `${upper} `
}

export type PriceAge = { ageDays: number; stale: boolean; label: string }

/** "today", "3 days ago", "2 weeks ago", "3 months ago"; stale after 60 days. */
export function describePriceAge(
  observedAt: string | Date,
  now: number,
): PriceAge {
  const seen =
    typeof observedAt === "string"
      ? Date.parse(observedAt)
      : observedAt.getTime()
  const ageDays = Number.isFinite(seen)
    ? Math.max(0, Math.floor((now - seen) / DAY_MS))
    : 0
  const plural = (count: number, unit: string) =>
    `${count} ${unit}${count === 1 ? "" : "s"} ago`
  const label =
    ageDays === 0
      ? "today"
      : ageDays === 1
        ? "yesterday"
        : ageDays < 14
          ? plural(ageDays, "day")
          : ageDays < 60
            ? plural(Math.floor(ageDays / 7), "week")
            : ageDays < 365
              ? plural(Math.floor(ageDays / 30), "month")
              : plural(Math.floor(ageDays / 365), "year")
  return { ageDays, stale: ageDays > SHOPPING_PRICE_STALE_DAYS, label }
}

/** A product the phone can recognise offline, with its latest price at this mall. */
export type CatalogEntry = LocalProduct & { latestPrice: LatestPrice | null }

export type ScanResolution =
  | { kind: "inCart"; line: LocalLine }
  | { kind: "known"; entry: CatalogEntry }
  | { kind: "unknown"; barcode: string }

/** Barcodes as the server stores them: trimmed, no inner spaces. */
export function normalizeBarcode(value: string) {
  return value.trim().replace(/\s+/g, "")
}

/**
 * What a scanned code means here: already in the cart (add one more), known
 * to the business (with or without a price at this mall), or new.
 */
export function resolveScan(
  code: string,
  lines: readonly LocalLine[],
  catalog: readonly CatalogEntry[],
): ScanResolution {
  const barcode = normalizeBarcode(code)
  const line = lines.find(
    (candidate) => !candidate.removed && candidate.product.barcode === barcode,
  )
  if (line) return { kind: "inCart", line }
  const entry = catalog.find((candidate) => candidate.barcode === barcode)
  return entry ? { kind: "known", entry } : { kind: "unknown", barcode }
}
