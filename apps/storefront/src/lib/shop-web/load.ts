import "server-only"

import type {
  CatalogCard,
  ShopCatalog,
  ShopOrderRow,
  ShopShopper,
  ShopView,
} from "@/components/shop-web/types"
import { shoppingCodeAppUrl } from "@/lib/shopping-code-link"
import { prisma } from "@ewatrade/db"
import { loadLiveStorefrontForHost } from "@ewatrade/db/queries"
import {
  hashShoppingCodeToken,
  isShoppingCodeToken,
  isShoppingError,
  readShopExperiences,
  resolveShoppingCode,
} from "@ewatrade/db/shopping"
import { catalogQuerySchema } from "@ewatrade/storefront-contracts/resources"
import { activeBusinessLogoMarkPath } from "@ewatrade/utils/business-logo"
import { cookies, headers } from "next/headers"
import { orderNumber } from "./core"
import { SHOP_GUEST_COOKIE, shopApi } from "./server"

export type ShopPage =
  | { kind: "invalid"; message: string }
  /** A private errand access code: joining happens in the app. */
  | { kind: "access"; businessName: string }
  | { kind: "shop"; shop: ShopView }

function initials(name: string) {
  return (
    name
      .replace(/[^\p{L}\p{N} ]/gu, "")
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0])
      .join("")
      .toUpperCase() || "S"
  )
}

async function businessFacts(tenantId: string) {
  const store = await prisma.store.findFirst({
    where: { tenantId },
    orderBy: { createdAt: "asc" },
    select: { addressLine1: true, city: true, supportPhone: true },
  })
  const place =
    [store?.addressLine1, store?.city].filter(Boolean).join(", ") || null
  return { place, phone: store?.supportPhone ?? null }
}

/** `/s/<token>` → what to show. Reading a code never joins or follows. */
export async function loadShopPage(token: string): Promise<ShopPage> {
  let business: {
    id: string
    name: string
    slug: string
    activeLogo: { id: string; state: string } | null
  }
  try {
    const resolved = await resolveShoppingCode(prisma, token)
    if (resolved.code.kind !== "SHOP")
      return { kind: "access", businessName: resolved.business.name }
    business = resolved.business
  } catch (error) {
    if (!isShoppingError(error)) throw error
    if (error.code !== "SHOP_NOT_AVAILABLE" || !isShoppingCodeToken(token))
      return { kind: "invalid", message: error.message }
    // Both experiences off: still show who the shop is ("not open yet").
    const row = await prisma.shoppingCode.findUnique({
      where: { tokenHash: hashShoppingCodeToken(token.trim()) },
      select: {
        tenant: {
          select: {
            id: true,
            name: true,
            slug: true,
            activeLogo: { select: { id: true, state: true } },
          },
        },
      },
    })
    if (!row) return { kind: "invalid", message: error.message }
    business = row.tenant
  }
  const [tenant, experiences, facts] = await Promise.all([
    prisma.tenant.findUnique({
      where: { id: business.id },
      select: { currencyCode: true },
    }),
    readShopExperiences(prisma, { tenantId: business.id, slug: business.slug }),
    businessFacts(business.id),
  ])
  return {
    kind: "shop",
    shop: {
      token,
      businessId: business.id,
      name: business.name,
      initials: initials(business.name),
      logoSrc: activeBusinessLogoMarkPath(business.activeLogo),
      currencyCode: tenant?.currencyCode ?? "NGN",
      place: facts.place,
      phone: facts.phone,
      inStore: experiences.inStore,
      storefrontUrl: experiences.online?.storefrontUrl ?? null,
      appUrl: shoppingCodeAppUrl(token),
    },
  }
}

/** The browser's guest (or account) session, from the httpOnly cookie. */
export async function shopGuestToken() {
  return (await cookies()).get(SHOP_GUEST_COOKIE)?.value ?? null
}

export async function shopApiForPage() {
  const guestToken = await shopGuestToken()
  return guestToken ? shopApi({ headers: await headers(), guestToken }) : null
}

/** Returning shopper: their orders at this shop and whether they're saved. */
export async function loadShopper(
  shop: ShopView,
): Promise<{ shopper: ShopShopper; orders: ShopOrderRow[] }> {
  const api = await shopApiForPage()
  if (!api) return { shopper: { signedIn: false, secured: false }, orders: [] }
  const [orders, status] = await Promise.allSettled([
    shop.inStore
      ? api.shop.orders.list.query({ businessId: shop.businessId })
      : Promise.resolve({ orders: [] }),
    api.shopping.secure.status.query(),
  ])
  const signedIn = status.status === "fulfilled"
  return {
    shopper: {
      signedIn,
      secured: signedIn ? status.value.secured : false,
    },
    orders:
      orders.status === "fulfilled"
        ? orders.value.orders
            .filter((order) => order.status !== "CANCELLED")
            .map((order) => ({
              id: order.id,
              number: orderNumber(order.id),
              status: order.status,
              itemCount: order.summary.itemCount,
              pricedTotalMinor: order.summary.pricedTotalMinor,
              missingPriceLineCount: order.summary.missingPriceLineCount,
              createdAt: new Date(order.createdAt).toISOString(),
            }))
        : [],
  }
}

/** Online: the live storefront's own catalog (same items, prices and photos). */
export async function loadShopCatalog(
  storefrontUrl: string,
  query: { q?: string; category?: string },
): Promise<ShopCatalog | null> {
  const parsed = catalogQuerySchema.safeParse({
    q: query.q?.trim() || undefined,
    category: query.category || undefined,
  })
  const listing = parsed.success ? parsed.data : {}
  const host = new URL(storefrontUrl).host
  const loaded = await loadLiveStorefrontForHost(
    prisma,
    host,
    undefined,
    listing,
  ).catch(() => null)
  if (!loaded) return null
  const { storefront } = loaded
  const items: CatalogCard[] = storefront.items
    .filter((item) => item.kind === "PRODUCT")
    .map((item) => ({
      id: item.id,
      name: item.name,
      priceMinor: item.priceMinor,
      isFromPrice: item.isFromPrice,
      photoUrl: item.photos?.[0]?.url ?? item.photoUrl ?? null,
      href: `${storefrontUrl}/?item=${encodeURIComponent(item.id)}`,
    }))
  return {
    items,
    categories: storefront.categories.map((category) => ({
      id: category.id,
      name: category.name,
    })),
    category: storefront.category,
    q: listing.q ?? "",
    hasMore: Boolean(storefront.nextCursor),
  }
}
