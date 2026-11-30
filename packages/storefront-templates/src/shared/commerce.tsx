"use client"

import {
  handleStorefrontItemClick,
  storefrontItemHref,
} from "@ewatrade/storefront-runtime/links"
import {
  StorefrontArtwork,
  StorefrontPrice,
} from "@ewatrade/storefront-runtime/primitives"
import {
  useStorefrontCatalog,
  useStorefrontContext,
} from "@ewatrade/storefront-runtime/react"
import { Button } from "@ewatrade/ui"
import Link from "next/link"
import type { ReactNode } from "react"
import { CatalogListingControls } from "./catalog-controls"
import {
  type CatalogListingScope,
  LISTING_NO_RESULTS,
  catalogCategoryNavVisible,
  catalogListingFiltered,
  catalogListingHasProducts,
  catalogListingHref,
  catalogListingQuery,
  catalogListingShowsControls,
  catalogRootCurrent,
  catalogSubcategoryLinks,
} from "./catalog-listing"
import { useCommerceDetail } from "./commerce-detail"
import { CommerceItemDialog } from "./commerce-item-dialog"
import { ServiceRequestPanel } from "./service-request-panel"
import { SubcategoryNav } from "./subcategory-nav"

export { useCommerceDetail } from "./commerce-detail"
export { TemplateActions, enquirySelection } from "./template-actions"
export { TemplateHost, useNavigation } from "./template-host"
export { catalogListingHref } from "./catalog-listing"

export { detailHistoryChange } from "./detail-history"

export function CommerceCollection({
  kind,
  heading,
  requestHeading,
  headingContent,
  requestHeadingContent,
  showCategories,
  customerChatOrigin,
  domain,
  after,
  syncUrl = false,
}: {
  kind: "retail" | "services"
  heading: string
  requestHeading?: string
  headingContent?: ReactNode
  requestHeadingContent?: ReactNode
  showCategories?: boolean
  customerChatOrigin: string
  domain: string
  after?: string
  syncUrl?: boolean
}) {
  const catalog = useStorefrontCatalog()
  const { mode, business } = useStorefrontContext()
  const items =
    kind === "services"
      ? catalog.items.filter((item) => item.kind === "SERVICE")
      : catalog.items
  const highlighted =
    kind === "services" && catalog.highlightedItem?.kind !== "SERVICE"
      ? null
      : catalog.highlightedItem
  const detail = useCommerceDetail({
    domain,
    initial: highlighted,
    history: syncUrl ? "push" : "none",
  })
  const { open, action } = detail
  const query = catalogListingQuery(catalog.query)
  const filtered = catalogListingFiltered(query)
  const listing = (scope?: CatalogListingScope, cursor?: string | null) =>
    catalogListingHref(scope, cursor, query)
  const subcategories = showCategories ? catalogSubcategoryLinks(catalog) : []
  return (
    <section
      className={`tf-collection tf-${kind}`}
      id="collection"
      aria-label={heading}
    >
      <div className="tf-section-head">
        <h2>{headingContent ?? heading}</h2>
        {showCategories && catalogCategoryNavVisible(catalog.categories) ? (
          <nav aria-label="Categories">
            <Link
              prefetch={false}
              href={listing()}
              aria-current={!catalog.category ? "page" : undefined}
            >
              All
            </Link>
            {catalog.categories.map((category) => (
              <Link
                prefetch={false}
                key={category.id}
                href={listing(category.id)}
                aria-current={catalogRootCurrent(catalog, category.id)}
              >
                {category.name}
              </Link>
            ))}
          </nav>
        ) : null}
      </div>
      {subcategories.length ? (
        <SubcategoryNav className="tf-subnav" current={catalog.subcategory}>
          {subcategories.map((link) => (
            <Link
              prefetch={false}
              key={link.id}
              href={listing(link.scope)}
              aria-current={link.current ? "page" : undefined}
            >
              {link.label}
            </Link>
          ))}
        </SubcategoryNav>
      ) : null}
      {catalogListingShowsControls(
        catalog,
        Boolean(filtered || query.sort || after),
      ) ? (
        <CatalogListingControls
          stockFilter={catalogListingHasProducts(catalog)}
          category={catalog.category}
          subcategory={catalog.subcategory}
          query={query}
          label={kind === "services" ? "Search services" : "Search items"}
        />
      ) : null}
      <div className={kind === "services" ? "tf-directory" : undefined}>
        {items.length ? (
          <div className={kind === "services" ? "tf-service-list" : "tf-grid"}>
            {items.map((item, index) =>
              kind === "services" ? (
                <article className="tf-service" key={item.id}>
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  <div>
                    <h3>{item.name}</h3>
                    {item.description ? <p>{item.description}</p> : null}
                  </div>
                  <div>
                    <StorefrontPrice
                      item={item}
                      chatAvailable={
                        action.allowed({ type: "openConversation" }) ||
                        action.allowed({
                          type: "whatsappEnquiry",
                          itemId: item.id,
                        })
                      }
                    />
                    <Button
                      variant="outline"
                      render={
                        // biome-ignore lint/a11y/useAnchorContent: Button renders its visible children into this anchor.
                        <a href={storefrontItemHref(item.id)} />
                      }
                      onClick={(event) =>
                        handleStorefrontItemClick(event, () =>
                          open(item, event.currentTarget),
                        )
                      }
                    >
                      View offering ↗
                    </Button>
                  </div>
                </article>
              ) : (
                <article className="tf-product" key={item.id}>
                  <a
                    href={storefrontItemHref(item.id)}
                    onClick={(event) =>
                      handleStorefrontItemClick(event, () =>
                        open(item, event.currentTarget),
                      )
                    }
                  >
                    <StorefrontArtwork item={item} />
                    <div>
                      <h3>{item.name}</h3>
                      <StorefrontPrice
                        item={item}
                        chatAvailable={
                          action.allowed({ type: "openConversation" }) ||
                          action.allowed({
                            type: "whatsappEnquiry",
                            itemId: item.id,
                          })
                        }
                      />
                    </div>
                  </a>
                </article>
              ),
            )}
          </div>
        ) : filtered ? (
          <div className="tf-empty">
            <h3>{LISTING_NO_RESULTS.title}</h3>
            <p>{LISTING_NO_RESULTS.description}</p>
            <Link
              prefetch={false}
              scroll={false}
              href={catalogListingHref(catalog)}
            >
              {LISTING_NO_RESULTS.reset}
            </Link>
          </div>
        ) : (
          <div className="tf-empty">
            <h3>
              {kind === "services"
                ? "No services listed yet"
                : "The collection is being prepared"}
            </h3>
            <p>
              {catalog.category
                ? "Try another category to see what's available."
                : `Check back soon for new ${kind === "services" ? "services" : "pieces"} from ${business.name}.`}
            </p>
          </div>
        )}
        {kind === "services" ? (
          <ServiceRequestPanel
            items={items}
            heading={requestHeadingContent ?? requestHeading}
            onOpen={open}
          />
        ) : null}
      </div>
      {catalog.hasHiddenItems ? (
        <p className="tf-help">A selection of this shop’s items is shown.</p>
      ) : null}
      {catalog.nextCursor || after ? (
        <nav className="tf-pagination" aria-label="More items">
          {catalog.nextCursor ? (
            <Link prefetch={false} href={listing(catalog, catalog.nextCursor)}>
              Show more
            </Link>
          ) : null}
          {after ? (
            <Link prefetch={false} href={listing(catalog)}>
              Back to start
            </Link>
          ) : null}
        </nav>
      ) : null}
      <CommerceItemDialog detail={detail} domain={domain} mode={mode} />
    </section>
  )
}
