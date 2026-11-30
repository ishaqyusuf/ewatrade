import { storefrontPresentation } from "@/lib/storefront-presentation"
import type { StorefrontCustomerView } from "@ewatrade/storefront-contracts/customer"
import type { StorefrontRoute as CommerceStudioRoute } from "@ewatrade/storefront-contracts/routes"
import { formatStorefrontPrice } from "@ewatrade/storefront-runtime/presentation"
import type { StorefrontClientSnapshot } from "@ewatrade/storefront-runtime/server"
import {
  serializeJsonLd,
  storefrontJsonLd,
} from "@ewatrade/storefront-runtime/structured-data"
import { storefrontUsesFeaturePage } from "@ewatrade/storefront-templates/feature-presentation"
import { StorefrontTemplate } from "@ewatrade/storefront-templates/render"
import { getStorefrontDomain, resolveCustomerChatOrigin } from "@ewatrade/utils"
import {
  CommerceStudioPage,
  StorefrontSharedPage,
} from "./storefront-commerce-page"
import { StorefrontPageBoundary } from "./storefront-shell"
import "@ewatrade/storefront-templates/styles.css"

export function StorefrontContent({
  snapshot,
  after,
  pageKey,
  route,
  customer,
}: {
  snapshot: StorefrontClientSnapshot
  after?: string
  pageKey?: string
  route?: CommerceStudioRoute
  customer?: StorefrontCustomerView
}) {
  const { resources } = snapshot
  const store = {
    ...resources.business,
    ...resources.catalog,
    ...resources.contact,
    isQaPreview: snapshot.mode === "preview",
  }
  const domain = `${store.slug}.${getStorefrontDomain(process.env.NEXT_PUBLIC_PLATFORM_DOMAIN ?? "ewatrade.com")}`
  const customerChatOrigin = resolveCustomerChatOrigin({
    chatUrl: process.env.NEXT_PUBLIC_CHAT_URL ?? process.env.CHAT_URL,
    storefrontUrl:
      process.env.NEXT_PUBLIC_STOREFRONT_URL ?? process.env.STOREFRONT_URL,
  })
  return (
    <>
      {/* Published template pages only. Drafts and Studio previews never render
          here; "preview" is a published QA tenant, described only in local
          development so it can be checked. Checkout, account and receipt
          routes are private and never describe themselves. */}
      {(snapshot.mode === "live" || process.env.NODE_ENV === "development") &&
      (!route || route.kind === "page") ? (
        <script
          type="application/ld+json"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonLd escapes <, > and & as JSON unicode escapes.
          dangerouslySetInnerHTML={{
            __html: serializeJsonLd(
              storefrontJsonLd({
                resources,
                platformDomain:
                  process.env.NEXT_PUBLIC_PLATFORM_DOMAIN ?? "ewatrade.com",
                pageKey: pageKey ?? "home",
                after,
              }),
            ),
          }}
        />
      ) : null}
      {store.highlightedItem && pageKey !== "about" ? (
        <noscript>
          <article>
            <h1>{store.highlightedItem.name}</h1>
            <p>{store.highlightedItem.description}</p>
            {store.highlightedItem.options.map((option) => (
              <p key={option.id}>
                {option.name}:{" "}
                {option.priceMinor === null
                  ? "Ask for a price"
                  : formatStorefrontPrice(
                      option.priceMinor,
                      option.currencyCode,
                    )}
                {option.availability === "OUT_OF_STOCK"
                  ? " · Out of stock"
                  : ""}
              </p>
            ))}
            <a href="/">Visit {store.name}</a>
          </article>
        </noscript>
      ) : null}
      <StorefrontPageBoundary
        data={storefrontPresentation(snapshot, customer, pageKey, route)}
      >
        {snapshot.composition.template.key === "commerce-studio" ? (
          <CommerceStudioPage
            snapshot={snapshot}
            domain={domain}
            pageKey={pageKey}
            route={route}
            customer={customer}
          />
        ) : storefrontUsesFeaturePage(snapshot, route) ? (
          <StorefrontSharedPage
            snapshot={snapshot}
            domain={domain}
            route={route}
            customer={customer}
          />
        ) : (
          <StorefrontTemplate
            sharedFeaturesManaged
            snapshot={snapshot}
            domain={domain}
            after={after}
            pageKey={pageKey}
            customerChatOrigin={customerChatOrigin}
            syncUrl
          />
        )}
      </StorefrontPageBoundary>
    </>
  )
}
