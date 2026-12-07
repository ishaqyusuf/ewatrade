import "@ewatrade/storefront-templates/catalog-v4/styles.css"
import {
  shoppingAppStoreLinks,
  shoppingCodeAppUrl,
} from "@/lib/shopping-code-link"
import { prisma } from "@ewatrade/db"
import { isShoppingError, resolveShoppingCode } from "@ewatrade/db/shopping"
import type { Metadata } from "next"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Open in the ẸwáTrade app",
  robots: { index: false, follow: false },
}

type Props = { params: Promise<{ token: string }> }

async function describe(token: string) {
  try {
    const resolved = await resolveShoppingCode(prisma, token)
    return { businessName: resolved.business.name, error: null }
  } catch (error) {
    if (isShoppingError(error))
      return { businessName: null, error: error.message }
    throw error
  }
}

/**
 * People without the app land here from a shopping code link. Reading the
 * code never joins anyone: joining happens in the app.
 */
export default async function ShoppingCodePage({ params }: Props) {
  const { token } = await params
  const appUrl = shoppingCodeAppUrl(token)
  const code = appUrl
    ? await describe(token)
    : { businessName: null, error: "This code isn't recognised." }
  const stores = shoppingAppStoreLinks()
  return (
    <main className="sf-catalog sf-neutral">
      <p>ẸwáTrade</p>
      {code.error ? (
        <>
          <h1>This code can’t be used</h1>
          <p>{code.error}</p>
        </>
      ) : (
        <>
          <h1>Shop for {code.businessName}</h1>
          <p>
            Open this link on your phone with the ẸwáTrade app to start
            shopping.
          </p>
          {appUrl ? (
            <p>
              <a href={appUrl}>Open in the app</a>
            </p>
          ) : null}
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
