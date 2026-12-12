"use client"

import {
  handleStorefrontItemClick,
  storefrontItemHref,
} from "@ewatrade/storefront-runtime/links"
import {
  StorefrontArtwork,
  availabilityLabel,
  formatStorefrontItemPrice,
  storefrontInitials,
} from "@ewatrade/storefront-runtime/primitives"
import {
  useStorefrontCatalog,
  useStorefrontContext,
  useStorefrontTheme,
} from "@ewatrade/storefront-runtime/react"
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  Field,
  FieldLabel,
  SelectControl,
} from "@ewatrade/ui"
import Link from "next/link"
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react"
import type { StorefrontComposition } from "../../../storefront-contracts/src/manifest"
import {
  type CatalogListingScope,
  LISTING_NO_RESULTS,
  catalogCategoryNavVisible,
  catalogListingFiltered,
  catalogListingHref,
  catalogListingQuery,
  catalogListingShowsControls,
  catalogRootCurrent,
  catalogSubcategoryLinks,
} from "../shared/catalog-listing"
import { useCommerceDetail } from "../shared/commerce-detail"
import { CurrentLinkNav, SubcategoryNav } from "../shared/subcategory-nav"
import { onAccentColor, readableCanvasColors } from "../shared/theme"
import { canvasVersion } from "./manifests"
import { useShopfrontEnquiry } from "./shopfront"
import { ShopfrontListingControls } from "./shopfront-collection"
import { ShopfrontIcon } from "./shopfront-icons"
import { Fan, Print, SwatchbookMark } from "./swatchbook-art"

export { SwatchbookMark }

export function isSwatchbook(
  template: { key: string; version: string },
  source = template.key,
) {
  return (
    template.key === "service-desk" &&
    template.version === canvasVersion &&
    source === template.key
  )
}

export function swatchbookPalette(theme: StorefrontComposition["theme"]) {
  const { background, accentText } = readableCanvasColors(theme)
  const accent =
    theme.accent.toLowerCase() === "#171717" ? "#253ad2" : accentText
  return {
    "--sw-accent": accent,
    "--sw-on-accent": onAccentColor(accent),
    "--sw-paper":
      theme.background.toLowerCase() === "#ffffff" ? "#fcfcf8" : background,
  }
}

export function SwatchbookActions({ domain }: { domain: string }) {
  const { share, sharing, notice, manualLink, publicUrl, enquiryHref } =
    useShopfrontEnquiry(domain)
  return (
    <div className="sw-actions">
      <Button
        type="button"
        variant="ghost"
        aria-label="Share"
        disabled={sharing}
        onClick={() => void share()}
      >
        <span>Share</span>
        <ShopfrontIcon name="share" />
      </Button>
      {enquiryHref && (
        <Button
          variant="outline"
          render={
            <a
              href={enquiryHref}
              aria-label="Contact on WhatsApp"
              data-storefront-event="storefront_whatsapp_clicked"
              target="_blank"
              rel="noopener noreferrer"
            >
              Contact <ShopfrontIcon name="arrow" />
            </a>
          }
        />
      )}
      {notice && (
        <output>
          {notice}
          {manualLink && <a href={publicUrl}>{publicUrl}</a>}
        </output>
      )}
    </div>
  )
}

export function SwatchbookIntro({
  headline,
  tagline,
  cover,
  browse,
}: {
  headline: ReactNode
  tagline: ReactNode
  cover?: string
  browse: boolean
}) {
  const { business } = useStorefrontContext()
  const words = typeof headline === "string" ? headline.trim().split(/\s+/) : []
  return (
    <div className="sw-intro">
      <h1>
        {words.length > 1 ? (
          <>
            {words.slice(0, -1).join(" ")} <em>{words.at(-1)}</em>
          </>
        ) : (
          headline
        )}
      </h1>
      <p>{tagline}</p>
      {browse && (
        <Button
          className="sw-primary"
          render={
            <a href="#collection">
              Explore services <ShopfrontIcon name="arrow" />
            </a>
          }
        />
      )}
      {cover ? (
        <img alt="" src={cover} width={600} height={400} />
      ) : (
        <Fan initials={storefrontInitials(business.name)} />
      )}
    </div>
  )
}

type Detail = ReturnType<typeof useCommerceDetail>

function RequestDetails({
  detail,
  heading,
  dialog,
}: { detail: Detail; heading: ReactNode; dialog: boolean }) {
  const id = useId()
  const {
    selected,
    options,
    currentOption,
    setOptionId,
    requestAction,
    itemAction,
    action,
  } = detail
  if (selected?.kind !== "SERVICE") return null
  const price = currentOption ?? selected
  const status = availabilityLabel(
    currentOption?.availability ?? selected.availability,
  )
  const unavailable =
    selected.availability === "OUT_OF_STOCK" ||
    currentOption?.availability === "OUT_OF_STOCK"
  return (
    <>
      <div className="sw-caption">
        {heading}
        <SwatchbookMark />
      </div>
      {dialog ? (
        <DialogTitle>{selected.name}</DialogTitle>
      ) : (
        <h3 aria-live="polite">{selected.name}</h3>
      )}
      {selected.description && <p>{selected.description}</p>}
      {currentOption && (
        <Field>
          <FieldLabel htmlFor={id}>Service option</FieldLabel>
          <SelectControl
            id={id}
            aria-label="Service option"
            value={currentOption.id}
            onValueChange={setOptionId}
            options={options.map((option) => ({
              value: option.id,
              label:
                option.availability === "OUT_OF_STOCK"
                  ? `${option.name} · Unavailable`
                  : option.name,
            }))}
          />
        </Field>
      )}
      <div className="sw-price" aria-live="polite">
        Listed price{" "}
        <strong>
          {price.priceMinor === null
            ? "Price not listed"
            : formatStorefrontItemPrice(
                price.priceMinor,
                price.currencyCode,
                !currentOption && selected.isFromPrice,
              )}
        </strong>
      </div>
      {status && <p>{status}</p>}
      {requestAction && (
        <>
          <Button
            className="sw-primary"
            disabled={action.busy || unavailable}
            onClick={() => void action.run(requestAction)}
          >
            Continue to request <ShopfrontIcon name="arrow" />
          </Button>
          <small>
            A request does not confirm an appointment, price or order.
          </small>
        </>
      )}
      {itemAction && (
        <Button
          variant="outline"
          disabled={action.busy}
          onClick={() => void action.run(itemAction)}
        >
          Ask on WhatsApp <ShopfrontIcon name="chat" />
        </Button>
      )}
      {!requestAction && !itemAction && !status && (
        <p>Online requests are unavailable for this service.</p>
      )}
      {action.notice && <output>{action.notice}</output>}
    </>
  )
}

export function SwatchbookCollection({
  heading,
  requestHeading,
  domain,
  syncUrl,
  showCategories,
  after,
}: {
  heading: ReactNode
  requestHeading: ReactNode
  domain: string
  syncUrl: boolean
  showCategories: boolean
  after?: string
}) {
  const catalog = useStorefrontCatalog()
  const theme = useStorefrontTheme()
  const items = catalog.items.filter((item) => item.kind === "SERVICE")
  const detail = useCommerceDetail({
    domain,
    initial:
      catalog.highlightedItem?.kind === "SERVICE"
        ? catalog.highlightedItem
        : null,
    fallback: items[0],
    history: syncUrl ? "push" : "none",
  })
  const query = catalogListingQuery(catalog.query)
  const listing = (scope?: CatalogListingScope, cursor?: string | null) =>
    catalogListingHref(scope, cursor, query)
  const filtered = catalogListingFiltered(query)
  const active = Boolean(filtered || query.sort || after)
  const [search, setSearch] = useState(active)
  const tools = useRef<HTMLDivElement>(null)
  const subcategories = showCategories ? catalogSubcategoryLinks(catalog) : []
  const categories =
    showCategories && catalogCategoryNavVisible(catalog.categories)
  const controls = catalogListingShowsControls(catalog, active, 2)
  const directory = useRef<HTMLDivElement>(null)
  const [compact, setCompact] = useState(false)
  // Follow the actual canvas, including a phone-size preview inside a wide editor.
  useEffect(() => {
    const site = directory.current?.closest(".cv-site")
    if (!site) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setCompact(entry.contentRect.width < 800)
    })
    observer.observe(site)
    return () => observer.disconnect()
  }, [])
  const hasDetail = detail.selected?.kind === "SERVICE"
  return (
    <div className="sw-directory" id="collection" ref={directory}>
      <div>
        <div className="sw-tools">
          <h2>{heading}</h2>
          {categories && (
            <CurrentLinkNav aria-label="Categories" current={catalog.category}>
              <Link
                prefetch={false}
                href={listing()}
                aria-current={!catalog.category ? "page" : undefined}
              >
                All
              </Link>
              {catalog.categories.map((c) => (
                <Link
                  prefetch={false}
                  key={c.id}
                  href={listing(c.id)}
                  aria-current={catalogRootCurrent(catalog, c.id)}
                >
                  {c.name}
                </Link>
              ))}
            </CurrentLinkNav>
          )}
          {controls && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Search and filters"
              aria-expanded={search}
              onClick={() => {
                setSearch(!search)
                if (!search)
                  requestAnimationFrame(() =>
                    tools.current
                      ?.querySelector<HTMLInputElement>("input[type=search]")
                      ?.focus(),
                  )
              }}
            >
              <ShopfrontIcon name="search" />
            </Button>
          )}
        </div>
        {subcategories.length > 0 && (
          <SubcategoryNav current={catalog.subcategory}>
            {subcategories.map((link) => (
              <Link
                key={link.id}
                prefetch={false}
                href={listing(link.scope)}
                aria-current={link.current ? "page" : undefined}
              >
                {link.label}
              </Link>
            ))}
          </SubcategoryNav>
        )}
        {controls && (
          <div ref={tools} hidden={!search}>
            <ShopfrontListingControls
              label="Search services"
              stockFilter={false}
              category={catalog.category ?? null}
              subcategory={
                catalog.category ? (catalog.subcategory ?? null) : null
              }
              query={query}
            />
          </div>
        )}
        {items.map((item, index) => (
          <Button
            key={item.id}
            className="sw-row"
            variant="ghost"
            aria-current={detail.selected?.id === item.id ? "true" : undefined}
            render={
              <a href={storefrontItemHref(item.id)}>
                {" "}
                {item.photoUrl ||
                (item.illustrationId && item.illustrationId !== "default") ? (
                  <StorefrontArtwork item={item} />
                ) : (
                  <Print id={index} />
                )}
                <span>
                  {item.name}
                  <small>
                    {availabilityLabel(item.availability) ??
                      item.options[0]?.name}
                  </small>
                </span>
                <span>
                  {item.priceMinor === null
                    ? "Price not listed"
                    : formatStorefrontItemPrice(
                        item.priceMinor,
                        item.currencyCode,
                        item.isFromPrice,
                      )}
                </span>
                <ShopfrontIcon name="arrow" />
              </a>
            }
            onClick={(event) =>
              handleStorefrontItemClick(event, () =>
                detail.open(item, event.currentTarget),
              )
            }
          />
        ))}
        {!items.length && (
          <div className="sw-empty">
            {filtered ? (
              <>
                <h3>{LISTING_NO_RESULTS.title}</h3>
                <p>{LISTING_NO_RESULTS.description}</p>
                <Link
                  prefetch={false}
                  scroll={false}
                  href={catalogListingHref(catalog)}
                >
                  {LISTING_NO_RESULTS.reset}
                </Link>
              </>
            ) : (
              <p>
                {catalog.category
                  ? "Try another category to see what's available."
                  : "No services listed yet"}
              </p>
            )}
          </div>
        )}
        {catalog.hasHiddenItems && (
          <p className="tf-help">A selection of this shop’s items is shown.</p>
        )}
        {(catalog.nextCursor || after) && (
          <nav className="tf-pagination" aria-label="More items">
            {catalog.nextCursor && (
              <Link
                prefetch={false}
                href={listing(catalog, catalog.nextCursor)}
              >
                Show more
              </Link>
            )}
            {after && (
              <Link prefetch={false} href={listing(catalog)}>
                Back to start
              </Link>
            )}
          </nav>
        )}
      </div>
      {hasDetail &&
        (compact ? (
          <Dialog
            open={!!detail.opened}
            onOpenChange={(open) => {
              if (!open) detail.close()
            }}
          >
            <DialogContent
              className="sw-panel sw-dialog"
              style={swatchbookPalette(theme) as CSSProperties}
              aria-describedby={undefined}
            >
              <RequestDetails detail={detail} heading={requestHeading} dialog />
            </DialogContent>
          </Dialog>
        ) : (
          <aside className="sw-panel" aria-label="Service details">
            <RequestDetails
              detail={detail}
              heading={requestHeading}
              dialog={false}
            />
          </aside>
        ))}
    </div>
  )
}
