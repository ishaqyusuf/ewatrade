import { addExactDecimals } from "@ewatrade/utils/exact-decimal"
import type {
  OrderStatus,
  PrismaClient,
  SellableOfferingKind,
} from "../../generated/prisma/client"

/** Bounded read limit per sales window. */
export const STOREFRONT_SALES_ORDER_LIMIT = 5000
export const STOREFRONT_SALES_PAGE_SIZE = 20

/** Draft, cancelled and refunded Orders are excluded from sales, matching Reports. */
const EXCLUDED_ORDER_STATUSES: OrderStatus[] = [
  "DRAFT",
  "CANCELLED",
  "REFUNDED",
]

export type StorefrontSalesOrderRow = {
  id: string
  storeId: string
  currencyCode: string
  status: OrderStatus
  totalMinor: number
  subtotalMinor: number
  discountMinor: number
  taxMinor: number
  serviceChargeMinor: number
  createdAt: Date
  lines: Array<{
    id: string
    kind: SellableOfferingKind
    offeringId: string
    quantity: { toString(): string } | number | string
    totalMinor: number
    offering: {
      catalogItemId: string
      name: string
    }
    snapshot: {
      catalogItemId: string
      catalogItemName: string
      variantId: string
      variantName: string
      offeringName: string
      inventoryUnitName: string | null
      currencyCode: string
    } | null
  }>
}

export type StorefrontSalesCurrencyTotal = {
  currencyCode: string
  orderCount: number
  orderValueMinor: number
  lineValueMinor: number
  adjustmentMinor: number
  previousOrderCount: number
  previousOrderValueMinor: number
}

export type StorefrontSalesUnitTotal = {
  unitLabel: string
  quantity: string
}

export type StorefrontSalesProductRow = {
  key: string
  catalogItemId: string
  variantId: string | null
  name: string
  variantName: string | null
  unitLabel: string
  currencyCode: string
  quantity: string
  previousQuantity: string
  lineValueMinor: number
  previousLineValueMinor: number
  orderCount: number
}

export type StorefrontSalesSummary = {
  window: {
    from: string
    before: string
    previousFrom: string
    previousBefore: string
    timeZone: string
  }
  requests: {
    submittedCount: number
    previousSubmittedCount: number
  }
  totals: {
    orderCount: number
    previousOrderCount: number
    distinctProductsSold: number
    previousDistinctProductsSold: number
    currencies: StorefrontSalesCurrencyTotal[]
    unitsByUnit: StorefrontSalesUnitTotal[]
    previousUnitsByUnit: StorefrontSalesUnitTotal[]
  }
  products: {
    items: StorefrontSalesProductRow[]
    totalCount: number
    nextCursor: string | null
  }
  partial: boolean
  sourceNote: string
}

function compareDecimalStrings(a: string, b: string): number {
  const numA = Number(a)
  const numB = Number(b)
  if (Number.isFinite(numA) && Number.isFinite(numB) && numA !== numB) {
    return numA - numB
  }
  return a.localeCompare(b)
}

function normalizeUnit(unitName: string | null | undefined): string {
  const trimmed = unitName?.trim()
  return trimmed && trimmed.length > 0 ? trimmed : "unit"
}

function aggregateOrders(orders: StorefrontSalesOrderRow[]) {
  const seenOrderIds = new Set<string>()
  const currencies = new Map<
    string,
    { orderCount: number; orderValueMinor: number; lineValueMinor: number }
  >()
  const unitsByUnit = new Map<string, string>()
  const distinctProducts = new Set<string>()
  const productMap = new Map<
    string,
    {
      key: string
      catalogItemId: string
      variantId: string | null
      name: string
      variantName: string | null
      unitLabel: string
      currencyCode: string
      quantity: string
      lineValueMinor: number
      orderIds: Set<string>
    }
  >()

  let orderCount = 0

  for (const order of orders) {
    if (EXCLUDED_ORDER_STATUSES.includes(order.status)) continue
    if (seenOrderIds.has(order.id)) continue
    seenOrderIds.add(order.id)
    orderCount += 1

    const curr = currencies.get(order.currencyCode) ?? {
      orderCount: 0,
      orderValueMinor: 0,
      lineValueMinor: 0,
    }
    curr.orderCount += 1
    curr.orderValueMinor += order.totalMinor
    currencies.set(order.currencyCode, curr)

    for (const line of order.lines) {
      curr.lineValueMinor += line.totalMinor
      if (line.kind === "SERVICE") continue
      const qty = line.quantity.toString()
      const catalogItemId =
        line.snapshot?.catalogItemId ?? line.offering.catalogItemId
      const variantId = line.snapshot?.variantId ?? null
      const name = line.snapshot?.catalogItemName ?? line.offering.name
      const variantName = line.snapshot?.variantName ?? null
      const unitLabel = normalizeUnit(line.snapshot?.inventoryUnitName)
      const currencyCode = line.snapshot?.currencyCode ?? order.currencyCode

      distinctProducts.add(catalogItemId)
      unitsByUnit.set(
        unitLabel,
        addExactDecimals(unitsByUnit.get(unitLabel) ?? "0", qty),
      )

      const key = `${catalogItemId}:${variantId ?? "_"}:${unitLabel}:${currencyCode}`
      const existing = productMap.get(key)
      if (existing) {
        existing.quantity = addExactDecimals(existing.quantity, qty)
        existing.lineValueMinor += line.totalMinor
        existing.orderIds.add(order.id)
      } else {
        productMap.set(key, {
          key,
          catalogItemId,
          variantId,
          name,
          variantName,
          unitLabel,
          currencyCode,
          quantity: qty,
          lineValueMinor: line.totalMinor,
          orderIds: new Set([order.id]),
        })
      }
    }
  }

  return {
    orderCount,
    currencies,
    unitsByUnit,
    distinctProductsCount: distinctProducts.size,
    productMap,
  }
}

export function summarizeStorefrontSales(input: {
  currentOrders: StorefrontSalesOrderRow[]
  previousOrders: StorefrontSalesOrderRow[]
  submittedRequestCount: number
  previousSubmittedRequestCount: number
  window: {
    from: Date
    before: Date
    previousFrom: Date
    previousBefore: Date
    timeZone: string
  }
  sort?: "units" | "value"
  cursor?: string | null
  limit?: number
  partial?: boolean
}): StorefrontSalesSummary {
  const current = aggregateOrders(input.currentOrders)
  const previous = aggregateOrders(input.previousOrders)

  const allCurrencyCodes = new Set([
    ...current.currencies.keys(),
    ...previous.currencies.keys(),
  ])
  const currencies: StorefrontSalesCurrencyTotal[] = [...allCurrencyCodes]
    .sort((a, b) => a.localeCompare(b))
    .map((currencyCode) => {
      const cur = current.currencies.get(currencyCode) ?? {
        orderCount: 0,
        orderValueMinor: 0,
        lineValueMinor: 0,
      }
      const prev = previous.currencies.get(currencyCode) ?? {
        orderCount: 0,
        orderValueMinor: 0,
        lineValueMinor: 0,
      }
      return {
        currencyCode,
        orderCount: cur.orderCount,
        orderValueMinor: cur.orderValueMinor,
        lineValueMinor: cur.lineValueMinor,
        adjustmentMinor: cur.orderValueMinor - cur.lineValueMinor,
        previousOrderCount: prev.orderCount,
        previousOrderValueMinor: prev.orderValueMinor,
      }
    })

  const sortUnits = (map: Map<string, string>): StorefrontSalesUnitTotal[] =>
    [...map.entries()]
      .map(([unitLabel, quantity]) => ({ unitLabel, quantity }))
      .sort(
        (a, b) =>
          compareDecimalStrings(b.quantity, a.quantity) ||
          a.unitLabel.localeCompare(b.unitLabel),
      )

  const sortMode = input.sort ?? "units"
  const allProducts: StorefrontSalesProductRow[] = [
    ...current.productMap.values(),
  ]
    .map((entry) => {
      const prev = previous.productMap.get(entry.key)
      return {
        key: entry.key,
        catalogItemId: entry.catalogItemId,
        variantId: entry.variantId,
        name: entry.name,
        variantName: entry.variantName,
        unitLabel: entry.unitLabel,
        currencyCode: entry.currencyCode,
        quantity: entry.quantity,
        previousQuantity: prev?.quantity ?? "0",
        lineValueMinor: entry.lineValueMinor,
        previousLineValueMinor: prev?.lineValueMinor ?? 0,
        orderCount: entry.orderIds.size,
      }
    })
    .sort((a, b) => {
      if (sortMode === "value") {
        return (
          b.lineValueMinor - a.lineValueMinor ||
          compareDecimalStrings(b.quantity, a.quantity) ||
          a.key.localeCompare(b.key)
        )
      }
      return (
        compareDecimalStrings(b.quantity, a.quantity) ||
        b.lineValueMinor - a.lineValueMinor ||
        a.key.localeCompare(b.key)
      )
    })

  const limit = Math.min(
    Math.max(1, input.limit ?? STOREFRONT_SALES_PAGE_SIZE),
    STOREFRONT_SALES_PAGE_SIZE,
  )
  let startIndex = 0
  if (input.cursor) {
    const idx = allProducts.findIndex((row) => row.key === input.cursor)
    if (idx >= 0) startIndex = idx + 1
  }
  const page = allProducts.slice(startIndex, startIndex + limit)
  const hasMore = startIndex + limit < allProducts.length
  const nextCursor = hasMore ? (page[page.length - 1]?.key ?? null) : null

  return {
    window: {
      from: input.window.from.toISOString(),
      before: input.window.before.toISOString(),
      previousFrom: input.window.previousFrom.toISOString(),
      previousBefore: input.window.previousBefore.toISOString(),
      timeZone: input.window.timeZone,
    },
    requests: {
      submittedCount: input.submittedRequestCount,
      previousSubmittedCount: input.previousSubmittedRequestCount,
    },
    totals: {
      orderCount: current.orderCount,
      previousOrderCount: previous.orderCount,
      distinctProductsSold: current.distinctProductsCount,
      previousDistinctProductsSold: previous.distinctProductsCount,
      currencies,
      unitsByUnit: sortUnits(current.unitsByUnit),
      previousUnitsByUnit: sortUnits(previous.unitsByUnit),
    },
    products: {
      items: page,
      totalCount: allProducts.length,
      nextCursor,
    },
    partial: Boolean(input.partial),
    sourceNote:
      "Counts confirmed storefront order requests linked to eligible commercial orders across all stores. Draft, cancelled, refunded, POS, preorder, and service-only requests are excluded.",
  }
}

const orderSelect = {
  id: true,
  storeId: true,
  currencyCode: true,
  status: true,
  totalMinor: true,
  subtotalMinor: true,
  discountMinor: true,
  taxMinor: true,
  serviceChargeMinor: true,
  createdAt: true,
  lines: {
    select: {
      id: true,
      kind: true,
      offeringId: true,
      quantity: true,
      totalMinor: true,
      offering: {
        select: {
          catalogItemId: true,
          name: true,
        },
      },
      snapshot: {
        select: {
          catalogItemId: true,
          catalogItemName: true,
          variantId: true,
          variantName: true,
          offeringName: true,
          inventoryUnitName: true,
          currencyCode: true,
        },
      },
    },
  },
} as const

/**
 * Business-wide storefront sales report across all eligible stores in 4 bounded
 * queries: current linked orders, previous linked orders, current submitted
 * requests, and previous submitted requests.
 */
export async function getStorefrontAnalyticsSalesReport(
  db: PrismaClient,
  input: {
    tenantId: string
    from: Date
    before: Date
    previousFrom: Date
    previousBefore: Date
    timeZone: string
    sort?: "units" | "value"
    cursor?: string | null
    limit?: number
  },
): Promise<StorefrontSalesSummary> {
  const [currentOrders, previousOrders, submittedCount, prevSubmittedCount] =
    await Promise.all([
      db.commercialOrder.findMany({
        where: {
          tenantId: input.tenantId,
          status: { notIn: EXCLUDED_ORDER_STATUSES },
          createdAt: { gte: input.from, lt: input.before },
          storefrontOrderRequest: { is: { tenantId: input.tenantId } },
        },
        select: orderSelect,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: STOREFRONT_SALES_ORDER_LIMIT + 1,
      }),
      db.commercialOrder.findMany({
        where: {
          tenantId: input.tenantId,
          status: { notIn: EXCLUDED_ORDER_STATUSES },
          createdAt: { gte: input.previousFrom, lt: input.previousBefore },
          storefrontOrderRequest: { is: { tenantId: input.tenantId } },
        },
        select: orderSelect,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: STOREFRONT_SALES_ORDER_LIMIT + 1,
      }),
      db.storefrontOrderRequest.count({
        where: {
          tenantId: input.tenantId,
          createdAt: { gte: input.from, lt: input.before },
        },
      }),
      db.storefrontOrderRequest.count({
        where: {
          tenantId: input.tenantId,
          createdAt: { gte: input.previousFrom, lt: input.previousBefore },
        },
      }),
    ])

  const partial =
    currentOrders.length > STOREFRONT_SALES_ORDER_LIMIT ||
    previousOrders.length > STOREFRONT_SALES_ORDER_LIMIT

  return summarizeStorefrontSales({
    currentOrders: currentOrders.slice(0, STOREFRONT_SALES_ORDER_LIMIT),
    previousOrders: previousOrders.slice(0, STOREFRONT_SALES_ORDER_LIMIT),
    submittedRequestCount: submittedCount,
    previousSubmittedRequestCount: prevSubmittedCount,
    window: {
      from: input.from,
      before: input.before,
      previousFrom: input.previousFrom,
      previousBefore: input.previousBefore,
      timeZone: input.timeZone,
    },
    sort: input.sort,
    cursor: input.cursor,
    limit: input.limit,
    partial,
  })
}
