import type { StorefrontOrderLineIssue } from "@ewatrade/storefront-contracts/orders"
import { ZodError } from "zod"
import type { PrismaClient } from "../../../generated/prisma/client"
import { loadLiveStorefrontForHost } from "../storefront-factory-loader"
import {
  StorefrontOrderError,
  readStorefrontPurchaseFacts,
  resolveStorefrontOrderingScope,
  submitStorefrontOrderRequest,
} from "../storefront-orders"
import type { DbClient } from "../types"
import { ShoppingError } from "./errors"
import { readShopExperiences } from "./shop"

type Env = Readonly<Record<string, string | undefined>>

/**
 * Online in the app (H5): the shop's own live storefront — the same catalog,
 * plan cap, prices, stock, ordering switches and order requests as its
 * website — read through the storefront's Host, so every storefront rule and
 * check applies unchanged. Only shops with Online switched on (and a live
 * storefront) answer.
 */
export async function resolveShopOnline(
  db: DbClient,
  input: { businessId: string },
  env: Env = process.env,
) {
  const tenant = await db.tenant.findUnique({
    where: { id: input.businessId },
    select: { id: true, slug: true, name: true, isActive: true },
  })
  if (!tenant?.isActive)
    throw new ShoppingError("NOT_FOUND", "We couldn't find this shop.")
  const experiences = await readShopExperiences(
    db,
    { tenantId: tenant.id, slug: tenant.slug },
    env,
  )
  if (!experiences.online)
    throw new ShoppingError(
      "SHOP_NOT_AVAILABLE",
      `${tenant.name} isn't taking online orders in the app right now.`,
    )
  const url = new URL(experiences.online.storefrontUrl)
  return {
    tenantId: tenant.id,
    name: tenant.name,
    host: url.host,
    storefrontUrl: experiences.online.storefrontUrl,
  }
}

export type ShopOnlineCatalogInput = {
  businessId: string
  category?: string
  subcategory?: string
  q?: string
  after?: string
}

/** One page of the shop's public catalog (products only), plus how it takes orders. */
export async function readShopOnlineCatalog(
  db: DbClient,
  input: ShopOnlineCatalogInput,
  env: Env = process.env,
) {
  const shop = await resolveShopOnline(db, input, env)
  const [loaded, scope] = await Promise.all([
    loadLiveStorefrontForHost(db, shop.host, input.after, {
      category: input.category,
      subcategory: input.subcategory,
      q: input.q,
    }),
    resolveStorefrontOrderingScope(db, shop.host),
  ])
  if (!loaded)
    throw new ShoppingError(
      "SHOP_NOT_AVAILABLE",
      `${shop.name} isn't taking online orders in the app right now.`,
    )
  const storefront = loaded.storefront
  return {
    business: {
      id: shop.tenantId,
      name: storefront.name,
      currencyCode: storefront.currencyCode,
    },
    storefrontUrl: shop.storefrontUrl,
    category: storefront.category,
    categories: storefront.categories,
    nextCursor: storefront.nextCursor,
    items: storefront.items
      .filter((item) => item.kind === "PRODUCT")
      .map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        category: item.category,
        /** API-relative; prefix with the API origin. */
        photoUrl: "photoUrl" in item ? (item.photoUrl ?? null) : null,
        unavailable: item.storefrontPolicy.unavailable,
        options: item.options.map((option) => ({
          id: option.id,
          name: option.name,
          priceMinor: option.priceMinor,
          availability: option.availability,
          stock: "stock" in option ? (option.stock ?? null) : null,
          unitLabel: option.unit?.label ?? null,
          photoUrl: "photoUrl" in option ? (option.photoUrl ?? null) : null,
        })),
      })),
    /** Null: the shop shows its catalog but isn't taking order requests now. */
    ordering: scope ? { fulfilment: scope.fulfilment } : null,
  }
}

export type ShopOnlineBagLine = {
  itemId: string
  offeringId: string
  quantity: number
}

/** Current price, availability and stock for the cart (read-only preview). */
export async function checkShopOnlineBag(
  db: PrismaClient,
  input: { businessId: string; lines: ShopOnlineBagLine[] },
  env: Env = process.env,
) {
  const shop = await resolveShopOnline(db, input, env)
  const scope = await resolveStorefrontOrderingScope(db, shop.host)
  if (!scope)
    throw new ShoppingError(
      "SHOP_NOT_AVAILABLE",
      `${shop.name} isn't taking order requests right now.`,
    )
  const lines = input.lines.slice(0, 20)
  const facts = await readStorefrontPurchaseFacts(db, scope, lines)
  return {
    fulfilment: scope.fulfilment,
    lines: lines.map((line) => {
      const fact = facts.get(line.offeringId)
      return {
        itemId: line.itemId,
        offeringId: line.offeringId,
        available: Boolean(
          fact?.public && fact.itemId === line.itemId && !fact.unavailable,
        ),
        priceMinor: fact?.priceMinor ?? null,
        stock: fact?.stock ?? ("unknown" as const),
        enough:
          !fact ||
          fact.availableQuantity === null ||
          Number(fact.availableQuantity) >= line.quantity,
      }
    }),
  }
}

export type ShopOnlineSubmitResult =
  | {
      ok: true
      reference: string
      receiptUrl: string
      replayed: boolean
    }
  | {
      ok: false
      message: string
      field?: string
      fields?: Record<string, string>
      issues?: StorefrontOrderLineIssue[]
    }

/**
 * Sends the cart as the storefront's own order request (same idempotency,
 * plan order allowance, price/stock re-checks and screening). It is a
 * request: the business confirms it and sets delivery, then the secure
 * receipt page shows how to pay.
 */
export async function submitShopOnlineOrder(
  db: PrismaClient,
  input: { businessId: string; order: unknown },
  context: {
    receiptSecret: string
    /** Receipt page origin for a storefront host. */
    originForHost: (host: string) => string
  },
  env: Env = process.env,
): Promise<ShopOnlineSubmitResult> {
  const shop = await resolveShopOnline(db, input, env)
  try {
    const result = await submitStorefrontOrderRequest(db, input.order, {
      host: shop.host,
      receiptSecret: context.receiptSecret,
      customerId: null,
    })
    return {
      ok: true,
      reference: result.reference,
      receiptUrl: `${context.originForHost(shop.host)}/receipt/${result.receiptToken}`,
      replayed: result.replayed,
    }
  } catch (error) {
    if (error instanceof StorefrontOrderError)
      return {
        ok: false,
        message: error.message,
        ...(error.field ? { field: error.field } : {}),
        ...(error.issues.length ? { issues: error.issues } : {}),
      }
    if (error instanceof ZodError) {
      const fields: Record<string, string> = {}
      for (const issue of error.issues) {
        const key = String(issue.path[0] ?? "form")
        fields[key] ??= issue.message
      }
      return { ok: false, message: "Check the highlighted details.", fields }
    }
    throw error
  }
}
