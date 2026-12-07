import "@ewatrade/storefront-templates/catalog-v4/styles.css"
import "@/components/shop-web/shop-web.css"
import { ShopHome } from "@/components/shop-web/shop-home"
import { appStoreIdFromUrl, shopTabs } from "@/lib/shop-web/core"
import { loadShopCatalog, loadShopPage, loadShopper } from "@/lib/shop-web/load"
import {
  shoppingAppStoreLinks,
  shoppingCodeAppUrl,
} from "@/lib/shopping-code-link"
import type { Metadata } from "next"
import { cache } from "react"

export const dynamic = "force-dynamic"

type Props = {
  params: Promise<{ token: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const load = cache(loadShopPage)
const one = (value: string | string[] | undefined) =>
  typeof value === "string" ? value : undefined

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params
  const page = await load(token)
  const appId = appStoreIdFromUrl(shoppingAppStoreLinks().ios)
  const appUrl = shoppingCodeAppUrl(token)
  return {
    title:
      page.kind === "shop"
        ? `${page.shop.name} · Shop with ẸwáTrade`
        : "Open in the ẸwáTrade app",
    robots: { index: false, follow: false },
    // iOS Smart App Banner; Safari shows it only when an App Store id is set.
    ...(appId
      ? { itunes: { appId, ...(appUrl ? { appArgument: appUrl } : {}) } }
      : {}),
  }
}

/**
 * A printed shop code without the app (plan 2026-12-07, H4): the shop on the
 * web, with In-store orders and/or Online ordering. Private errand access
 * codes keep the "open in the app" page.
 */
export default async function ShoppingCodePage({
  params,
  searchParams,
}: Props) {
  const { token } = await params
  const search = await searchParams
  const page = await load(token)
  if (page.kind !== "shop")
    return (
      <AccessCodePage
        token={token}
        businessName={page.kind === "access" ? page.businessName : null}
        error={page.kind === "invalid" ? page.message : null}
      />
    )
  const { shop } = page
  const tabs = shopTabs({ inStore: shop.inStore, online: shop.storefrontUrl })
  const asked = one(search.tab)
  const tab =
    asked === "online" || asked === "instore"
      ? tabs.includes(asked)
        ? asked
        : null
      : null
  const current = tab ?? tabs[0] ?? null
  const [shopper, catalog] = await Promise.all([
    loadShopper(shop),
    current === "online" && shop.storefrontUrl
      ? loadShopCatalog(shop.storefrontUrl, {
          q: one(search.q),
          category: one(search.category),
        })
      : Promise.resolve(null),
  ])
  return (
    <div className="sw">
      <ShopHome
        shop={shop}
        tabs={tabs}
        tab={current}
        orders={shopper.orders}
        shopper={shopper.shopper}
        catalog={catalog}
      />
    </div>
  )
}

/** Private shopping access codes (errand runners): joining happens in the app. */
function AccessCodePage({
  token,
  businessName,
  error,
}: {
  token: string
  businessName: string | null
  error: string | null
}) {
  const appUrl = shoppingCodeAppUrl(token)
  const stores = shoppingAppStoreLinks()
  return (
    <main className="sf-catalog sf-neutral">
      <p>ẸwáTrade</p>
      {error || !appUrl ? (
        <>
          <h1>This code can’t be used</h1>
          <p>{error ?? "This code isn’t recognised."}</p>
        </>
      ) : (
        <>
          <h1>Shop for {businessName}</h1>
          <p>
            Open this link on your phone with the ẸwáTrade app to start
            shopping.
          </p>
          <p>
            <a href={appUrl}>Open in the app</a>
          </p>
        </>
      )}
      {stores.ios || stores.android ? (
        <p>
          Don’t have the app?{" "}
          {stores.ios ? <a href={stores.ios}>App Store</a> : null}
          {stores.ios && stores.android ? " · " : null}
          {stores.android ? <a href={stores.android}>Google Play</a> : null}
        </p>
      ) : (
        <p>Don’t have the app? Ask the business owner for an invite.</p>
      )}
    </main>
  )
}
