"use client"

import { Button } from "@ewatrade/ui"

import { StorefrontBrandMark } from "@ewatrade/storefront-runtime/brand-mark"
import { useOptionalStorefrontCommerce } from "@ewatrade/storefront-runtime/commerce/provider"
import { storefrontPhotoProps } from "@ewatrade/storefront-runtime/photo-sources"
import type { StorefrontClientSnapshot } from "@ewatrade/storefront-runtime/server"
import { type CSSProperties, type ReactNode, useRef, useState } from "react"
import type { StorefrontComposition } from "../../../storefront-contracts/src/manifest"
import type {
  PublicCatalogItem,
  StorefrontBusinessLogo,
  StorefrontCategory,
} from "../../../storefront-contracts/src/resources"
import { storeFacts } from "../shared/store-facts"
import { useTemplateActions } from "../shared/template-actions"
import { useNavigation } from "../shared/template-host"
import { onAccentColor, readableCanvasColors } from "../shared/theme"
import { AssemblyMark } from "./assembly"
import { EditorialSearch } from "./editorial-page"
import { canvasVersion } from "./manifests"
import { ShopfrontIcon } from "./shopfront-icons"

/**
 * Catalog shopfront (Workshop catalog-v4 direction 01). Everything here is
 * derived from the loaded store at render time: no manifest field backs it,
 * and a chip, button or step is left out when its data or capability is missing.
 */
export const SHOPFRONT_TEMPLATE = "catalog-v4"

/** Only the Catalog canvas template's own sections on a Catalog page take the shopfront design. */
export function isShopfront(
  template: { key: string; version: string },
  sourceKey = template.key,
) {
  return (
    template.key === SHOPFRONT_TEMPLATE &&
    template.version === canvasVersion &&
    sourceKey === SHOPFRONT_TEMPLATE
  )
}

type Step = { title: string; text: string }

/**
 * The page's theme variables for UI rendered outside `.cv-site`, such as the
 * item dialog, which portals to the document body.
 */
export function shopfrontThemeStyle(theme: StorefrontComposition["theme"]) {
  const colors = readableCanvasColors(theme)
  return {
    "--cv-accent": theme.accent,
    "--cv-accent-text": colors.accentText,
    "--cv-background": colors.background,
    "--cv-on-accent": onAccentColor(theme.accent),
    "--cv-radius":
      theme.radius === "none"
        ? "0px"
        : theme.radius === "rounded"
          ? "14px"
          : "4px",
    fontFamily:
      theme.font === "serif"
        ? 'Georgia, "Times New Roman", serif'
        : '"Geist", system-ui, sans-serif',
  } as CSSProperties
}

/**
 * Workshop store-shape 02: an Empty or Tiny store whose whole visible catalog
 * is on this page is shopped from the hero's Order card instead of a grid.
 */
export function shopfrontOrderInHero(snapshot: StorefrontClientSnapshot) {
  const facts = storeFacts(snapshot)
  return (
    (facts.band === "empty" || facts.band === "tiny") &&
    facts.completeListing &&
    snapshot.resources.catalog.items.length >= facts.total
  )
}

export function shopfrontFacts(snapshot: StorefrontClientSnapshot) {
  const facts = storeFacts(snapshot)
  const picking = shopfrontOrderInHero(snapshot)
  const { total, known } = facts
  // An unknown or empty store is worded as a general catalog.
  const offer = facts.offer === "empty" ? "mixed" : facts.offer
  const noun =
    offer === "services"
      ? ["service", "services"]
      : offer === "products"
        ? ["product", "products"]
        : ["item", "items"]
  // A free-plan cap hides part of the store, so no total is claimed then.
  const countLabel =
    total && !facts.hasHiddenItems
      ? `${total} ${total === 1 ? noun[0] : noun[1]}`
      : null
  const { pickup, delivery, label: fulfilmentLabel } = facts.fulfilment
  const {
    whatsapp,
    chat,
    serviceRequests: requests,
    orders: ordering,
  } = facts.channels
  const confirm = offer === "services" ? "request" : "order"
  const steps: Step[] = [
    {
      title:
        offer === "services"
          ? "Choose a service"
          : picking
            ? "Pick what you need"
            : offer === "products"
              ? "Browse the products"
              : "Browse the catalog",
      // Pages such as About load no catalog: an empty list there is unknown,
      // not empty, so only known counts may say nothing is listed yet.
      text:
        total || !known
          ? "See what is available and what it costs."
          : `New ${offer === "mixed" ? "products and services" : offer} are being added.`,
    },
  ]
  if (whatsapp)
    steps.push({
      title: "Message us on WhatsApp",
      text: `Ask a question or confirm your ${confirm} in chat.`,
    })
  else if (chat)
    steps.push({
      title: "Message us",
      text: `Ask a question or confirm your ${confirm} in chat.`,
    })
  else if (requests)
    steps.push({
      title: "Send a request",
      text: "Pick an option and tell us what you need.",
    })
  else if (ordering)
    steps.push({
      title: "Send an order request",
      text: "Add items to your bag and send the request.",
    })
  if (fulfilmentLabel)
    steps.push({
      title: fulfilmentLabel,
      text: "Agree how you get it when you confirm.",
    })
  return {
    store: facts,
    offer,
    countLabel,
    pickup,
    delivery,
    fulfilmentLabel,
    browseLabel:
      offer === "services"
        ? "See services"
        : offer === "products"
          ? "Browse products"
          : "Browse the catalog",
    stepsHeading:
      offer === "services" ? "How requests work" : "How ordering works",
    // One step alone is no "how it works".
    steps: steps.length > 1 ? steps : [],
  }
}

/** Live WhatsApp enquiry link, only when the business allows enquiries. */
export function useShopfrontEnquiry(domain: string) {
  const actions = useTemplateActions({ domain })
  const allowed = useNavigation().allowed({
    type: "whatsappEnquiry",
    itemId: "storefront",
  })
  return { ...actions, enquiryHref: allowed ? actions.enquiryHref : null }
}

export function WhatsAppLink({
  href,
  className,
  label,
  children,
}: {
  href: string
  className: string
  label: string
  children: ReactNode
}) {
  return (
    <a
      className={className}
      aria-label={label}
      href={href}
      data-storefront-event="storefront_whatsapp_clicked"
      target="_blank"
      rel="noopener noreferrer"
    >
      <ShopfrontIcon name="chat" />
      {children}
    </a>
  )
}

function ShareNotice({
  notice,
  manualLink,
  publicUrl,
}: { notice: string; manualLink: boolean; publicUrl: string }) {
  return notice ? (
    <output className="cv-notice">
      {notice}
      {manualLink ? <a href={publicUrl}>{publicUrl}</a> : null}
    </output>
  ) : null
}

export function ShopfrontHeader({
  atelier = false,
  assembly = false,
  name,
  logo,
  pages,
  current,
  domain,
  onPageChange,
  sticky,
}: {
  atelier?: boolean
  assembly?: boolean
  name: string
  logo?: StorefrontBusinessLogo | null
  /** Pages worth a link: About drops out when it has nothing written to say. */
  pages: readonly { key: string }[]
  current: string
  domain: string
  onPageChange?: (key: string) => void
  sticky: boolean
}) {
  const { enquiryHref, share, sharing, notice, manualLink, publicUrl } =
    useShopfrontEnquiry(domain)
  const commerce = useOptionalStorefrontCommerce()
  const [menu, setMenu] = useState(false)
  const bag = commerce?.ordering ? commerce.bag.lines.length : null
  const go = (key: string) =>
    onPageChange
      ? (event: { preventDefault(): void }) => {
          event.preventDefault()
          setMenu(false)
          onPageChange(key)
        }
      : undefined
  return (
    <header
      className={`cv-header cv-shopfront-header${sticky ? " cv-sticky" : ""}`}
    >
      <div className="cv-wrap">
        {!assembly && (atelier || pages.length > 1) && (
          <Button
            variant="ghost"
            size="icon"
            type="button"
            className="cv-menu cv-icon-button"
            aria-label="Menu"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            <ShopfrontIcon name="menu" />
          </Button>
        )}
        <a className="cv-brand" href="/" onClick={go("home")}>
          {assembly && !logo && <AssemblyMark />}
          <StorefrontBrandMark
            name={name}
            logo={logo}
            markClassName={assembly ? undefined : "cv-mark"}
          >
            <strong>{name}</strong>
          </StorefrontBrandMark>
        </a>
        {/* Atelier also puts sharing and contact in the mobile menu. */}
        {atelier || pages.length > 1 ? (
          <nav aria-label="Storefront pages" data-open={menu}>
            {pages.map((entry) => (
              <a
                key={entry.key}
                href={entry.key === "home" ? "/" : `/${entry.key}`}
                aria-current={current === entry.key ? "page" : undefined}
                onClick={go(entry.key)}
              >
                {entry.key === "home"
                  ? atelier || assembly
                    ? "Shop"
                    : "Home"
                  : "About"}
              </a>
            ))}
            {atelier && (
              <>
                <Button
                  variant="ghost"
                  type="button"
                  className="at-share"
                  disabled={sharing}
                  onClick={() => void share()}
                >
                  Share
                </Button>
                {enquiryHref && (
                  <a
                    href={enquiryHref}
                    className="at-chat"
                    target="_blank"
                    rel="noreferrer"
                  >
                    WhatsApp <ShopfrontIcon name="arrow" />
                  </a>
                )}
              </>
            )}
          </nav>
        ) : null}
        <div className="cv-header-actions">
          {(atelier || assembly) && <EditorialSearch />}
          <Button
            variant="ghost"
            size="icon"
            type="button"
            className="cv-icon-button cv-share-store"
            aria-label="Share store"
            disabled={sharing}
            onClick={() => void share()}
          >
            <ShopfrontIcon name="share" />
          </Button>
          {bag !== null ? (
            <Button
              variant="ghost"
              size="icon"
              type="button"
              className="cv-icon-button cv-bag"
              data-shopfront-bag=""
              aria-label={`Bag, ${bag} ${bag === 1 ? "item" : "items"}`}
              onClick={() => commerce?.setBagOpen(true)}
            >
              <ShopfrontIcon name="bag" />
              {assembly ? (
                <>
                  <span className="as-bag-label">Bag</span> ({bag})
                </>
              ) : (
                <span className="cv-bag-count" aria-hidden="true">
                  {bag}
                </span>
              )}
            </Button>
          ) : null}
          {enquiryHref && !atelier && (!assembly || bag === null) ? (
            <WhatsAppLink
              href={enquiryHref}
              className="cv-btn cv-btn-solid cv-header-whatsapp"
              label="Enquire on WhatsApp"
            >
              <span>{assembly ? "Contact" : "Enquire on WhatsApp"}</span>
            </WhatsAppLink>
          ) : null}
        </div>
      </div>
      <ShareNotice
        notice={notice}
        manualLink={manualLink}
        publicUrl={publicUrl}
      />
    </header>
  )
}

/** Items in a root category or any of its subcategories. */
export function shopfrontCategoryItems(
  items: readonly PublicCatalogItem[],
  category: StorefrontCategory,
) {
  return items.filter(
    (item) =>
      item.category &&
      (item.category.id === category.id ||
        category.subcategories?.some((sub) => sub.id === item.category?.id)),
  )
}

export function ShopfrontHero({
  snapshot,
  headline,
  tagline,
  cover,
  browse,
  order,
  domain,
}: {
  snapshot: StorefrontClientSnapshot
  headline: ReactNode
  tagline: ReactNode
  cover: { url: string } | null
  /** The page lists the catalog, so Browse has somewhere to go. */
  browse: boolean
  /** Store-shape 02: the Order card that replaces media and Browse on small stores. */
  order?: ReactNode
  domain: string
}) {
  const facts = shopfrontFacts(snapshot)
  const { store } = facts
  const { enquiryHref } = useShopfrontEnquiry(domain)
  const { items } = snapshot.resources.catalog
  const sold = store.allSoldOut
  const browsable = !order && browse && items.length > 0 && !sold
  const single =
    order && items.length === 1 && items[0]?.kind === "PRODUCT"
      ? items[0].photoUrl
      : null
  const photos = Array.from(
    new Set(
      [
        cover?.url,
        ...(store.photoCoverage >= 0.5
          ? items.map((item) => item.photoUrl)
          : []),
      ].filter((url): url is string => !!url),
    ),
  ).slice(0, 3)
  const [slide, setSlide] = useState(0)
  const start = useRef<number | null>(null)
  const index = slide % Math.max(1, photos.length)
  const photo = !order && photos[index]
  const move = (step: number) =>
    setSlide((index + step + photos.length) % photos.length)
  const carousel = photo && photos.length > 1
  const chips = [
    // Beside the Order card, whose head names the fulfilment, only the
    // combined offer earns a chip.
    order ? (
      facts.pickup && facts.delivery ? (
        <li key="both">
          <ShopfrontIcon name="truck" />
          {"Pickup & delivery"}
        </li>
      ) : null
    ) : null,
    facts.pickup && !order ? (
      <li key="pickup">
        <ShopfrontIcon name="pin" />
        Pickup
      </li>
    ) : null,
    facts.delivery && !order ? (
      <li key="delivery">
        <ShopfrontIcon name="truck" />
        Delivery
      </li>
    ) : null,
    // The Order card lists every item, and Shop all names the total.
    facts.countLabel && !order && !photo ? (
      <li key="count">
        <ShopfrontIcon name="spark" />
        {facts.countLabel}
      </li>
    ) : null,
  ].filter(Boolean)
  return (
    <div
      className={`cv-hero${order ? " cv-hero-order" : photo ? " cv-cover" : " cv-hero-solo"}`}
      onTouchStart={
        carousel
          ? (e) => {
              start.current = e.touches[0]?.clientX ?? null
            }
          : undefined
      }
      onTouchEnd={
        carousel
          ? (e) => {
              const x = e.changedTouches[0]?.clientX
              if (
                start.current !== null &&
                x !== undefined &&
                Math.abs(start.current - x) > 55
              )
                move(x < start.current ? 1 : -1)
              start.current = null
            }
          : undefined
      }
    >
      {photo && (
        <img
          {...storefrontPhotoProps(photo, { slot: "feature", priority: true })}
          alt=""
        />
      )}
      <div className="cv-hero-copy">
        {single && (
          <img
            className="cv-single-photo"
            {...storefrontPhotoProps(single, {
              slot: "feature",
              priority: true,
            })}
            alt=""
          />
        )}
        {sold ? (
          <div className="cv-soldout">
            <p>
              <strong>Everything is sold out right now.</strong>
            </p>
            {enquiryHref ? (
              <WhatsAppLink
                href={enquiryHref}
                className="cv-btn"
                label="Ask on WhatsApp when it's back"
              >
                Ask when it's back
              </WhatsAppLink>
            ) : null}
          </div>
        ) : null}
        {chips.length ? <ul className="cv-facts">{chips}</ul> : null}
        <h1>{headline}</h1>
        <p className="cv-lede">{tagline}</p>
        {!order && (browsable || (enquiryHref && !sold)) ? (
          <div className="cv-cta-row">
            {browsable ? (
              <a className="cv-btn cv-btn-solid" href="#collection">
                {facts.countLabel && store.total >= 2
                  ? `Shop all ${store.total}`
                  : facts.browseLabel}
                <ShopfrontIcon name="arrow" />
              </a>
            ) : null}
            {enquiryHref && !sold ? (
              <WhatsAppLink
                href={enquiryHref}
                className="cv-btn cv-btn-line"
                label="Enquire on WhatsApp"
              >
                Enquire on WhatsApp
              </WhatsAppLink>
            ) : null}
          </div>
        ) : null}
      </div>
      {carousel && (
        <div className="cv-pager">
          <span aria-live="polite">
            {index + 1} / {photos.length}
          </span>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label="Previous photo"
            onClick={() => move(-1)}
          >
            <ShopfrontIcon name="arrow" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label="Next photo"
            onClick={() => move(1)}
          >
            <ShopfrontIcon name="arrow" />
          </Button>
        </div>
      )}
      {order}
    </div>
  )
}

/** "How ordering works", built only from the store's real channels. */
export function ShopfrontSteps({
  snapshot,
}: { snapshot: StorefrontClientSnapshot }) {
  const { steps, stepsHeading } = shopfrontFacts(snapshot)
  return steps.length ? (
    <div className="cv-steps">
      <h2>{stepsHeading}</h2>
      <ol>
        {steps.map((step, index) => (
          <li key={step.title}>
            <span className="cv-step-number" aria-hidden="true">
              {index + 1}
            </span>
            <h3>{step.title}</h3>
            <p>{step.text}</p>
          </li>
        ))}
      </ol>
    </div>
  ) : null
}

export function ShopfrontStory({
  snapshot,
  eyebrow,
  headline,
  story,
  cover,
  showStory,
}: {
  snapshot: StorefrontClientSnapshot
  eyebrow: string
  headline: ReactNode
  story: ReactNode
  cover: { url: string } | null
  /** Published pages leave out a story with nothing real to tell. */
  showStory: boolean
}) {
  const photo = snapshot.resources.catalog.items.find((item) => item.photoUrl)
  const media = cover ? (
    <img src={cover.url} alt="" width={1200} height={900} />
  ) : photo?.photoUrl ? (
    <img
      {...storefrontPhotoProps(photo.photoUrl, { slot: "feature" })}
      alt={photo.name}
    />
  ) : null
  return (
    <>
      {showStory ? (
        <div className={`cv-story-grid${media ? "" : " cv-story-solo"}`}>
          <div>
            <p className="cv-eyebrow">{eyebrow}</p>
            <h2>{headline}</h2>
            <p className="cv-lede">{story}</p>
          </div>
          {media ? <div className="cv-story-media">{media}</div> : null}
        </div>
      ) : null}
      <ShopfrontSteps snapshot={snapshot} />
    </>
  )
}

export function ShopfrontContact({
  snapshot,
  heading,
  cta,
  ctaText,
  domain,
  editing,
}: {
  snapshot: StorefrontClientSnapshot
  heading: ReactNode
  cta: ReactNode
  ctaText: string
  domain: string
  /** Studio keeps the message label editable even where WhatsApp is not live. */
  editing: boolean
}) {
  const { fulfilmentLabel } = shopfrontFacts(snapshot)
  // "Message us" names its channel; a label that already says WhatsApp stays as written.
  const channel = /whatsapp/i.test(ctaText) ? "" : " on WhatsApp"
  const { enquiryHref, share, sharing, notice, manualLink, publicUrl } =
    useShopfrontEnquiry(domain)
  return (
    <div className="cv-contact-card">
      <div>
        <h2>{heading}</h2>
        <p>{snapshot.resources.business.name}</p>
        {/* Customers are already on the store: its address adds nothing here. */}
        {fulfilmentLabel ? <p className="cv-muted">{fulfilmentLabel}</p> : null}
      </div>
      <div className="cv-cta-row">
        {editing ? (
          <span className="cv-btn cv-btn-solid">
            <ShopfrontIcon name="chat" />
            <span>
              {cta}
              {channel}
            </span>
          </span>
        ) : enquiryHref ? (
          <WhatsAppLink
            href={enquiryHref}
            className="cv-btn cv-btn-solid"
            label={`${ctaText}${channel}`}
          >
            {cta}
            {channel}
          </WhatsAppLink>
        ) : null}
        <Button
          variant="outline"
          type="button"
          className="cv-btn cv-btn-line"
          disabled={sharing}
          onClick={() => void share()}
        >
          <ShopfrontIcon name="share" />
          Share
        </Button>
        <ShareNotice
          notice={notice}
          manualLink={manualLink}
          publicUrl={publicUrl}
        />
      </div>
    </div>
  )
}
