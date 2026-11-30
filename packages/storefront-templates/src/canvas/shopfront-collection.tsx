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
  useStorefrontTheme,
} from "@ewatrade/storefront-runtime/react"
import Form from "next/form"
import Link from "next/link"
import { type ReactNode, useId } from "react"
import type {
  PublicCatalogItem,
  StorefrontCategory,
} from "../../../storefront-contracts/src/resources"
import { useListingFormPruning } from "../shared/catalog-controls"
import {
  type CatalogListingQuery,
  type CatalogListingScope,
  LISTING_AVAILABILITY,
  LISTING_NO_RESULTS,
  LISTING_PRICE_SORT_NOTE,
  LISTING_SEARCH_MAX,
  LISTING_SORTS,
  catalogCategoryNavVisible,
  catalogListingCustomized,
  catalogListingFiltered,
  catalogListingHasProducts,
  catalogListingHref,
  catalogListingPathHref,
  catalogListingPriceSorted,
  catalogListingQuery,
  catalogListingShowsControls,
  catalogRootCurrent,
  catalogSubcategoryLinks,
} from "../shared/catalog-listing"
import { useCommerceDetail } from "../shared/commerce-detail"
import { CommerceItemDialog } from "../shared/commerce-item-dialog"
import { CurrentLinkNav, SubcategoryNav } from "../shared/subcategory-nav"
import {
  WhatsAppLink,
  shopfrontThemeStyle,
  useShopfrontEnquiry,
} from "./shopfront"
import { ShopfrontIcon } from "./shopfront-icons"

/** Items in a root category or any of its subcategories. */
function categoryCount(
  items: readonly PublicCatalogItem[],
  category: StorefrontCategory,
) {
  return items.filter(
    (item) =>
      item.category &&
      (item.category.id === category.id ||
        category.subcategories?.some((sub) => sub.id === item.category?.id)),
  ).length
}

/** Catalog shopfront listing: counted category chips, quiet search, cards and a tinted empty state. */
export function ShopfrontCollection({
  heading,
  headingContent,
  showCategories,
  domain,
  after,
  syncUrl = false,
}: {
  heading: string
  headingContent?: ReactNode
  showCategories?: boolean
  domain: string
  after?: string
  syncUrl?: boolean
}) {
  const catalog = useStorefrontCatalog()
  const { mode, business } = useStorefrontContext()
  const theme = useStorefrontTheme()
  const { items } = catalog
  const detail = useCommerceDetail({
    domain,
    initial: catalog.highlightedItem,
    history: syncUrl ? "push" : "none",
  })
  const { open, action } = detail
  const { enquiryHref } = useShopfrontEnquiry(domain)
  const query = catalogListingQuery(catalog.query)
  const filtered = catalogListingFiltered(query)
  const listing = (scope?: CatalogListingScope, cursor?: string | null) =>
    catalogListingHref(scope, cursor, query)
  const subcategories = showCategories ? catalogSubcategoryLinks(catalog) : []
  // Counts are shown only when this page holds the whole store, so they are never partial.
  const complete =
    !catalog.nextCursor &&
    !after &&
    !catalog.hasHiddenItems &&
    !catalog.category &&
    !filtered
  const services = items.filter((item) => item.kind === "SERVICE").length
  const noun =
    services === items.length
      ? ["service", "services"]
      : services
        ? ["item", "items"]
        : ["product", "products"]
  const count =
    complete && items.length
      ? `${items.length} ${items.length === 1 ? noun[0] : noun[1]}`
      : null
  const chatAvailable = (item: PublicCatalogItem) =>
    action.allowed({ type: "openConversation" }) ||
    action.allowed({ type: "whatsappEnquiry", itemId: item.id })
  return (
    <section
      className="tf-collection cv-collection"
      id="collection"
      aria-label={heading}
    >
      <div className="cv-section-head">
        <h2>{headingContent ?? heading}</h2>
        {count ? <span className="cv-count">{count}</span> : null}
      </div>
      {showCategories && catalogCategoryNavVisible(catalog.categories) ? (
        <CurrentLinkNav
          className="cv-chips"
          aria-label="Categories"
          current={catalog.category}
        >
          <Link
            prefetch={false}
            href={listing()}
            aria-current={!catalog.category ? "page" : undefined}
          >
            All
            {complete ? <span>{items.length}</span> : null}
          </Link>
          {catalog.categories.map((category) => (
            <Link
              prefetch={false}
              key={category.id}
              href={listing(category.id)}
              aria-current={catalogRootCurrent(catalog, category.id)}
            >
              {category.name}
              {complete ? <span>{categoryCount(items, category)}</span> : null}
            </Link>
          ))}
        </CurrentLinkNav>
      ) : null}
      {subcategories.length ? (
        <SubcategoryNav
          className="tf-subnav cv-subchips"
          current={catalog.subcategory}
        >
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
        <ShopfrontListingControls
          key={`${catalog.category ?? ""}|${catalog.subcategory ?? ""}|${query.q ?? ""}|${query.availability ?? ""}|${query.sort ?? ""}`}
          category={catalog.category ?? null}
          subcategory={catalog.category ? (catalog.subcategory ?? null) : null}
          query={query}
          label={
            services === items.length && items.length
              ? "Search services"
              : "Search products"
          }
          stockFilter={
            catalogListingHasProducts(catalog) || Boolean(query.availability)
          }
        />
      ) : null}
      {items.length ? (
        <div className={`cv-grid${items.length < 3 ? " cv-grid-few" : ""}`}>
          {items.map((item) => {
            const offeringId = item.options[0]?.id
            const request =
              item.kind === "SERVICE" &&
              !!offeringId &&
              action.allowed({
                type: "openServiceRequest",
                itemId: item.id,
                offeringId,
              })
            return (
              <article className="cv-card" key={item.id}>
                <a
                  href={storefrontItemHref(item.id)}
                  onClick={(event) =>
                    handleStorefrontItemClick(event, () =>
                      open(item, event.currentTarget),
                    )
                  }
                >
                  <StorefrontArtwork item={item} />
                  {item.category ? (
                    <span className="cv-card-meta">{item.category.name}</span>
                  ) : null}
                  <h3>{item.name}</h3>
                  <StorefrontPrice
                    item={item}
                    chatAvailable={chatAvailable(item)}
                  />
                </a>
                {request ? (
                  <button
                    type="button"
                    className="cv-btn cv-btn-line cv-card-cta"
                    aria-label={`Request ${item.name}`}
                    onClick={(event) => open(item, event.currentTarget)}
                  >
                    Request
                  </button>
                ) : null}
              </article>
            )
          })}
        </div>
      ) : filtered ? (
        <div className="cv-empty">
          <h3>{LISTING_NO_RESULTS.title}</h3>
          <p>{LISTING_NO_RESULTS.description}</p>
          <Link
            prefetch={false}
            scroll={false}
            className="cv-btn cv-btn-line"
            href={catalogListingHref(catalog)}
          >
            {LISTING_NO_RESULTS.reset}
          </Link>
        </div>
      ) : (
        <div className="cv-empty">
          <span className="cv-empty-icon" aria-hidden="true">
            <ShopfrontIcon name="bag" />
          </span>
          <h3>The collection is being prepared</h3>
          <p>
            {catalog.category
              ? "Try another category to see what's available."
              : `Check back soon for new pieces from ${business.name}.`}
          </p>
          {enquiryHref && !catalog.category ? (
            <WhatsAppLink
              href={enquiryHref}
              className="cv-btn cv-btn-solid"
              label="Ask what's coming on WhatsApp"
            >
              Ask what's coming
            </WhatsAppLink>
          ) : null}
        </div>
      )}
      {catalog.hasHiddenItems ? (
        <p className="tf-help">A selection of this shop’s items is shown.</p>
      ) : null}
      {catalog.nextCursor || after ? (
        <nav className="tf-pagination cv-pagination" aria-label="More items">
          {catalog.nextCursor ? (
            <Link
              prefetch={false}
              className="cv-btn cv-btn-line"
              href={listing(catalog, catalog.nextCursor)}
            >
              Show more
            </Link>
          ) : null}
          {after ? (
            <Link
              prefetch={false}
              className="cv-btn cv-btn-line"
              href={listing(catalog)}
            >
              Back to start
            </Link>
          ) : null}
        </nav>
      ) : null}
      <CommerceItemDialog
        detail={detail}
        domain={domain}
        mode={mode}
        className="cv-shopfront cv-sf-detail"
        style={shopfrontThemeStyle(theme)}
      />
    </section>
  )
}

/**
 * The shared GET listing form, laid out quietly: search in a soft field, and
 * availability and sort in a native <details> Filter on phones. Wide screens
 * show the filters inline where the browser can style <details> content.
 */
function ShopfrontListingControls({
  category,
  subcategory,
  query,
  label,
  stockFilter,
}: {
  category: string | null
  subcategory: string | null
  query: CatalogListingQuery
  label: string
  stockFilter: boolean
}) {
  const id = useId()
  const form = useListingFormPruning()
  const priceSorted = catalogListingPriceSorted(query)
  const submit = (event: { currentTarget: HTMLSelectElement }) =>
    event.currentTarget.form?.requestSubmit()
  return (
    <Form
      ref={form}
      action="/"
      scroll={false}
      prefetch={false}
      // biome-ignore lint/a11y/useSemanticElements: a GET form with the search landmark role is the standard search pattern.
      role="search"
      aria-label={label}
      className="sf-listing-controls cv-tools"
    >
      {category ? (
        <input type="hidden" name="category" value={category} />
      ) : null}
      {subcategory ? (
        <input type="hidden" name="subcategory" value={subcategory} />
      ) : null}
      <label className="cv-search">
        <ShopfrontIcon name="search" />
        <span className="cv-sr">Search</span>
        <input
          type="search"
          name="q"
          defaultValue={query.q ?? ""}
          maxLength={LISTING_SEARCH_MAX}
          placeholder={label}
          autoComplete="off"
          enterKeyHint="search"
        />
      </label>
      <details
        className="cv-filter"
        open={Boolean(query.availability || query.sort) || undefined}
      >
        <summary className="cv-btn cv-btn-line">
          <ShopfrontIcon name="sliders" />
          Filter
        </summary>
        <div className="cv-filter-panel">
          {stockFilter ? (
            <label className="cv-select" htmlFor={`${id}-availability`}>
              <span className="cv-sr">Availability</span>
              <select
                id={`${id}-availability`}
                name="availability"
                defaultValue={query.availability ?? ""}
                onChange={submit}
              >
                <option value="">All items</option>
                {LISTING_AVAILABILITY.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="cv-select" htmlFor={`${id}-sort`}>
            <span className="cv-sr">Sort</span>
            <select
              id={`${id}-sort`}
              name="sort"
              defaultValue={query.sort ?? ""}
              aria-describedby={priceSorted ? `${id}-sort-note` : undefined}
              onChange={submit}
            >
              <option value="">Default order</option>
              {LISTING_SORTS.map((entry) => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}
                </option>
              ))}
            </select>
          </label>
          {priceSorted ? (
            <p className="cv-filter-note" id={`${id}-sort-note`}>
              {LISTING_PRICE_SORT_NOTE}
            </p>
          ) : null}
          <button type="submit" className="cv-btn cv-btn-solid cv-apply">
            Apply
          </button>
          {category || catalogListingCustomized(query) ? (
            <Link
              prefetch={false}
              scroll={false}
              className="cv-btn cv-btn-line"
              href={catalogListingPathHref("/")}
            >
              Clear filters
            </Link>
          ) : null}
        </div>
      </details>
    </Form>
  )
}
