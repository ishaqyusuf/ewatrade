"use client"

import {
  Button,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  SelectControl,
} from "@ewatrade/ui"

import { itemSoldOut } from "@ewatrade/storefront-runtime/commerce/model"
import { useOptionalStorefrontCommerce } from "@ewatrade/storefront-runtime/commerce/provider"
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
import type { StorefrontClientSnapshot } from "@ewatrade/storefront-runtime/server"
import Form from "next/form"
import Link from "next/link"
import { type ReactNode, useId, useState } from "react"
import type { PublicCatalogItem } from "../../../storefront-contracts/src/resources"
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
import { quickAddOption } from "../shared/quick-add"
import { storeFacts } from "../shared/store-facts"
import { CurrentLinkNav, SubcategoryNav } from "../shared/subcategory-nav"
import { assemblyForm, assemblyPalette, isAssembly } from "./assembly"
import { atelierPalette, isAtelier } from "./atelier"
import { useEditorialPage } from "./editorial-page"
import {
  WhatsAppLink,
  shopfrontCategoryItems,
  shopfrontThemeStyle,
  useShopfrontEnquiry,
} from "./shopfront"
import { ShopfrontIcon } from "./shopfront-icons"

type CollectionProps = {
  /** The page's snapshot, for the store facts that shape the listing. */
  snapshot: StorefrontClientSnapshot
  heading: string
  headingContent?: ReactNode
  showCategories?: boolean
  domain: string
  after?: string
  syncUrl?: boolean
}

// Editorial covers and their listings share a single item history and search field.
export function ShopfrontCollection(props: CollectionProps) {
  const page = useEditorialPage()
  return page ? (
    <Listing {...props} detail={page.detail} />
  ) : (
    <StandaloneCollection {...props} />
  )
}

function StandaloneCollection(props: CollectionProps) {
  const catalog = useStorefrontCatalog()
  const detail = useCommerceDetail({
    domain: props.domain,
    initial: catalog.highlightedItem,
    history: props.syncUrl ? "push" : "none",
  })
  return <Listing {...props} detail={detail} />
}

function Listing({
  snapshot,
  heading,
  headingContent,
  showCategories,
  domain,
  after,
  detail,
}: CollectionProps & { detail: ReturnType<typeof useCommerceDetail> }) {
  const page = useEditorialPage()
  const atelier = isAtelier(snapshot.composition.template)
  const assembly = isAssembly(snapshot.composition.template)
  const editorial = atelier || assembly
  const catalog = useStorefrontCatalog()
  const { mode, business } = useStorefrontContext()
  const theme = useStorefrontTheme()
  const { items } = catalog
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
  const store = storeFacts(snapshot)
  const activeFilters = Boolean(filtered || query.sort || after)
  const controls =
    page?.controls ?? catalogListingShowsControls(catalog, activeFilters)
  const [localTools, setLocalTools] = useState(activeFilters)
  const toolsOpen = page?.toolsOpen ?? localTools
  const setToolsOpen = page?.setToolsOpen ?? setLocalTools
  const chips =
    showCategories &&
    catalogCategoryNavVisible(catalog.categories) &&
    (editorial || !store.known || store.total >= 7)
  const commerce = useOptionalStorefrontCommerce()
  const [list, setList] = useState<boolean | null>(null)
  const rows = list ?? (!editorial && store.photoCoverage < 0.5)
  const sold = store.allSoldOut
  const tools = controls ? (
    <div
      className={assembly ? "as-tools" : undefined}
      hidden={!assembly && !toolsOpen}
    >
      <ShopfrontListingControls
        sortOnly={assembly && !toolsOpen && !activeFilters}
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
          (!sold && catalogListingHasProducts(catalog)) ||
          Boolean(query.availability)
        }
      />
    </div>
  ) : null
  const chatAvailable = (item: PublicCatalogItem) =>
    action.allowed({ type: "openConversation" }) ||
    action.allowed({ type: "whatsappEnquiry", itemId: item.id })
  return (
    <section
      className="tf-collection cv-collection"
      id="collection"
      aria-label={heading}
    >
      {editorial && sold && <p>Everything is sold out right now.</p>}
      <div className="cv-browse">
        <div className="cv-section-head">
          <h2>{headingContent ?? heading}</h2>
          {count && !assembly ? (
            <span
              className="cv-count"
              aria-label={editorial ? count : undefined}
            >
              {editorial ? items.length : count}
            </span>
          ) : null}
        </div>
        {!assembly && items.length > 0 && (
          <Button
            variant="ghost"
            size="icon"
            type="button"
            className="cv-layout cv-icon-button"
            aria-label={rows ? "Grid view" : "List view"}
            onClick={() => setList(!rows)}
          >
            <ShopfrontIcon name={rows ? "grid" : "list"} />
          </Button>
        )}
        {!assembly && controls && (
          <Button
            variant="ghost"
            type="button"
            className="cv-discover"
            aria-label="Search and filters"
            aria-expanded={toolsOpen}
            onClick={() => setToolsOpen(!toolsOpen)}
          >
            <ShopfrontIcon name={editorial ? "sliders" : "search"} />
            <span>Filters</span>
          </Button>
        )}
        {chips ? (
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
              {complete && !assembly ? <span>{items.length}</span> : null}
            </Link>
            {catalog.categories.map((category) => (
              <Link
                prefetch={false}
                key={category.id}
                href={listing(category.id)}
                aria-current={catalogRootCurrent(catalog, category.id)}
              >
                {category.name}
                {complete && !assembly ? (
                  <span>{shopfrontCategoryItems(items, category).length}</span>
                ) : null}
              </Link>
            ))}
          </CurrentLinkNav>
        ) : null}
        {assembly && tools}
      </div>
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
      {!assembly && tools}
      {items.length && rows ? (
        <ul className="cv-list">
          {items.map((item) => (
            <ShopfrontListRow
              key={item.id}
              item={item}
              detail={detail}
              chat={chatAvailable(item)}
              sold={sold}
            />
          ))}
        </ul>
      ) : items.length ? (
        <div className={`cv-grid${items.length < 3 ? " cv-grid-few" : ""}`}>
          {items.map((item, index) => {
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
              <article
                className={`cv-card${sold ? " cv-card-sold" : ""}${assembly ? ` ${assemblyForm(index)}` : ""}`}
                key={item.id}
              >
                <a
                  href={storefrontItemHref(item.id)}
                  onClick={(event) =>
                    handleStorefrontItemClick(event, () =>
                      open(item, event.currentTarget),
                    )
                  }
                >
                  {/* All sold out is said once, above; no badge on every card. */}
                  <StorefrontArtwork
                    item={sold ? { ...item, availability: null } : item}
                  />
                  {item.category && !assembly ? (
                    <span className="cv-card-meta">{item.category.name}</span>
                  ) : null}
                  <h3>{item.name}</h3>
                  {assembly && <ShopfrontIcon name="plus" />}
                  <StorefrontPrice
                    item={item}
                    chatAvailable={chatAvailable(item)}
                  />
                </a>
                {!assembly &&
                  commerce?.ordering &&
                  !sold &&
                  item.availability !== "OUT_OF_STOCK" &&
                  !itemSoldOut(item) &&
                  quickAddOption(item) && (
                    <Button
                      variant="ghost"
                      size="icon"
                      type="button"
                      className="cv-add cv-icon-button"
                      aria-label={`Choose quantity for ${item.name}`}
                      onClick={(event) => open(item, event.currentTarget)}
                    >
                      <ShopfrontIcon name="plus" />
                    </Button>
                  )}
                {request ? (
                  <Button
                    variant="outline"
                    type="button"
                    className="cv-btn cv-btn-line cv-card-cta"
                    aria-label={`Request ${item.name}`}
                    onClick={(event) => open(item, event.currentTarget)}
                  >
                    Request
                  </Button>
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
        quantityPicker
        expandArtwork={atelier}
        singleEnquiry={assembly}
        detail={detail}
        domain={domain}
        mode={mode}
        className={
          assembly
            ? `cv-shopfront cv-sf-detail cv-assembly ${assemblyForm(items.findIndex((item) => item.id === detail.selected?.id))}`
            : atelier
              ? "cv-shopfront cv-sf-detail cv-atelier"
              : "cv-shopfront cv-sf-detail"
        }
        style={{
          ...shopfrontThemeStyle(theme),
          ...(atelier ? atelierPalette(theme) : {}),
          ...(assembly ? assemblyPalette(theme) : {}),
        }}
      />
    </section>
  )
}

/** The same GET form keeps server-side catalog filtering, pagination and Back in sync. */
export function ShopfrontListingControls({
  sortOnly = false,
  compact = false,
  category,
  subcategory,
  query,
  label,
  stockFilter,
}: {
  sortOnly?: boolean
  compact?: boolean
  category: string | null
  subcategory: string | null
  query: CatalogListingQuery
  label: string
  stockFilter: boolean
}) {
  const page = useEditorialPage()
  const id = useId()
  const [filtersOpen, setFiltersOpen] = useState(() =>
    catalogListingCustomized(query),
  )
  const form = useListingFormPruning()
  const priceSorted = catalogListingPriceSorted(query)
  // Base UI updates the named form input after the selection commits.
  const submit = () => {
    requestAnimationFrame(() => form.current?.requestSubmit())
  }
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
      data-sort-only={sortOnly || undefined}
    >
      {category ? (
        <input type="hidden" name="category" value={category} />
      ) : null}
      {subcategory ? (
        <input type="hidden" name="subcategory" value={subcategory} />
      ) : null}
      <InputGroup className="cv-search">
        <InputGroupAddon>
          <ShopfrontIcon name="search" />
        </InputGroupAddon>
        <InputGroupInput
          ref={page?.search}
          aria-label={label}
          type="search"
          name="q"
          defaultValue={query.q ?? ""}
          maxLength={LISTING_SEARCH_MAX}
          placeholder={label}
          autoComplete="off"
          enterKeyHint="search"
        />
      </InputGroup>
      {compact && (
        <Button
          variant="ghost"
          size="icon"
          type="button"
          aria-label="Sort and filters"
          aria-expanded={filtersOpen}
          aria-controls={id}
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          <ShopfrontIcon name="sliders" />
        </Button>
      )}
      <div className="cv-filter" id={id} hidden={compact && !filtersOpen}>
        {stockFilter && !sortOnly && (
          <SelectControl
            aria-label="Availability"
            name="availability"
            defaultValue={query.availability ?? ""}
            onValueChange={submit}
            options={[
              { value: "", label: "All items" },
              ...LISTING_AVAILABILITY,
            ]}
          />
        )}
        <SelectControl
          aria-label="Sort"
          name="sort"
          defaultValue={query.sort ?? ""}
          aria-describedby={priceSorted ? `${id}-sort-note` : undefined}
          onValueChange={submit}
          options={[
            { value: "", label: sortOnly ? "Sort by" : "Default order" },
            ...LISTING_SORTS,
          ]}
        />
        {priceSorted ? (
          <p className="cv-filter-note" id={`${id}-sort-note`}>
            {LISTING_PRICE_SORT_NOTE}
          </p>
        ) : null}
        <Button type="submit" className="cv-btn cv-btn-solid cv-apply">
          Apply
        </Button>
        {!sortOnly && (category || catalogListingCustomized(query)) ? (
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
    </Form>
  )
}

/** A photo-light catalog's row: name and unit, price, and the item's own next step. */
function ShopfrontListRow({
  item,
  detail,
  chat,
  sold,
}: {
  item: PublicCatalogItem
  detail: ReturnType<typeof useCommerceDetail>
  chat: boolean
  sold: boolean
}) {
  const commerce = useOptionalStorefrontCommerce()
  const add =
    commerce?.ordering && item.options.length === 1 && quickAddOption(item)
  const option = quickAddOption(item)
  const inBag = option
    ? commerce?.bag.lines.find((line) => line.offeringId === option.id)
    : undefined
  const offeringId = item.options[0]?.id
  const request =
    item.kind === "SERVICE" &&
    !!offeringId &&
    detail.action.allowed({
      type: "openServiceRequest",
      itemId: item.id,
      offeringId,
    })
  const out =
    item.availability === "OUT_OF_STOCK" ||
    (item.kind === "PRODUCT" && itemSoldOut(item))
  const meta =
    item.options.length > 1
      ? `${item.options.length} options`
      : (item.options[0]?.unit?.label ?? null)
  const openDetail = (event: { currentTarget: HTMLElement }) =>
    detail.open(item, event.currentTarget)
  return (
    <li className="cv-list-row">
      <a
        href={storefrontItemHref(item.id)}
        onClick={(event) =>
          handleStorefrontItemClick(event, () =>
            detail.open(item, event.currentTarget),
          )
        }
      >
        <h3>{item.name}</h3>
        {meta ? <small>{meta}</small> : null}
      </a>
      <StorefrontPrice
        item={sold ? { ...item, availability: null } : item}
        chatAvailable={chat}
      />
      {sold ? null : out ? (
        <span className="cv-sold">Sold out</span>
      ) : request ? (
        <Button
          variant="outline"
          type="button"
          className="cv-btn cv-btn-line"
          aria-label={`Request ${item.name}`}
          onClick={openDetail}
        >
          Request
        </Button>
      ) : add ? (
        <Button
          variant="outline"
          type="button"
          className="cv-btn cv-btn-line"
          aria-label={
            inBag
              ? `Add another ${item.name}, ${inBag.quantity} in bag`
              : `Choose quantity for ${item.name}`
          }
          onClick={openDetail}
        >
          {inBag ? `In bag · ${inBag.quantity}` : "Add to bag"}
        </Button>
      ) : item.kind === "PRODUCT" &&
        item.options.length > 1 &&
        commerce?.ordering ? (
        <Button
          variant="outline"
          type="button"
          className="cv-btn cv-btn-line"
          aria-label={`Choose options for ${item.name}`}
          onClick={openDetail}
        >
          Choose
        </Button>
      ) : null}
    </li>
  )
}
