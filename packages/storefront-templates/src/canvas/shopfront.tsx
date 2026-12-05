"use client"

import { StorefrontBrandMark } from "@ewatrade/storefront-runtime/brand-mark"
import { useOptionalStorefrontCommerce } from "@ewatrade/storefront-runtime/commerce/provider"
import { productWhatsAppUrl } from "@ewatrade/storefront-runtime/links"
import type { StorefrontClientSnapshot } from "@ewatrade/storefront-runtime/server"
import type { CSSProperties, ReactNode } from "react"
import type { StorefrontComposition } from "../../../storefront-contracts/src/manifest"
import type { StorefrontBusinessLogo } from "../../../storefront-contracts/src/resources"
import { useTemplateActions } from "../shared/template-actions"
import { useNavigation } from "../shared/template-host"
import { onAccentColor, readableCanvasColors } from "../shared/theme"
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

export function shopfrontFacts(snapshot: StorefrontClientSnapshot) {
  const { catalog, commerce, contact } = snapshot.resources
  const counts = catalog.offeringCounts ?? {
    products: catalog.items.filter((item) => item.kind === "PRODUCT").length,
    services: catalog.items.filter((item) => item.kind === "SERVICE").length,
  }
  const total = counts.products + counts.services
  const knownEmpty = catalog.offeringCounts !== undefined
  const offer =
    counts.services && !counts.products
      ? "services"
      : counts.products && !counts.services
        ? "products"
        : "mixed"
  const noun =
    offer === "services"
      ? ["service", "services"]
      : offer === "products"
        ? ["product", "products"]
        : ["item", "items"]
  // A free-plan cap hides part of the store, so no total is claimed then.
  const countLabel =
    total && !catalog.hasHiddenItems
      ? `${total} ${total === 1 ? noun[0] : noun[1]}`
      : null
  const fulfilment = commerce?.fulfilment ?? []
  const pickup = fulfilment.includes("pickup")
  const delivery = fulfilment.includes("delivery")
  const fulfilmentLabel =
    pickup && delivery
      ? "Pickup & delivery"
      : pickup
        ? "Pickup"
        : delivery
          ? "Delivery"
          : null
  const { capabilities } = snapshot
  const whatsapp =
    capabilities.whatsappEnquiry.available &&
    !!productWhatsAppUrl(contact.whatsAppPhone, "store", "https://store/")
  const chat = capabilities.conversation.available
  const requests =
    counts.services > 0 &&
    capabilities.serviceRequest.available &&
    !!contact.serviceRequestEntry
  const ordering = counts.products > 0 && !!commerce?.orderRequests.available
  const confirm = offer === "services" ? "request" : "order"
  const steps: Step[] = [
    {
      title:
        offer === "services"
          ? "Choose a service"
          : offer === "products"
            ? "Browse the products"
            : "Browse the catalog",
      // Pages such as About load no catalog: an empty list there is unknown,
      // not empty, so only known counts may say nothing is listed yet.
      text:
        total || !knownEmpty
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
  name,
  logo,
  pages,
  current,
  domain,
  onPageChange,
  sticky,
}: {
  name: string
  logo?: StorefrontBusinessLogo | null
  pages: readonly { key: string }[]
  current: string
  domain: string
  onPageChange?: (key: string) => void
  sticky: boolean
}) {
  const { enquiryHref, share, sharing, notice, manualLink, publicUrl } =
    useShopfrontEnquiry(domain)
  const commerce = useOptionalStorefrontCommerce()
  const bag = commerce?.ordering ? commerce.bag.lines.length : null
  const go = (key: string) =>
    onPageChange
      ? (event: { preventDefault(): void }) => {
          event.preventDefault()
          onPageChange(key)
        }
      : undefined
  return (
    <header
      className={`cv-header cv-shopfront-header${sticky ? " cv-sticky" : ""}`}
    >
      <div className="cv-wrap">
        <a className="cv-brand" href="/" onClick={go("home")}>
          <StorefrontBrandMark name={name} logo={logo} markClassName="cv-mark">
            <strong>{name}</strong>
          </StorefrontBrandMark>
        </a>
        <nav aria-label="Storefront pages">
          {pages.map((entry) => (
            <a
              key={entry.key}
              href={entry.key === "home" ? "/" : `/${entry.key}`}
              aria-current={current === entry.key ? "page" : undefined}
              onClick={go(entry.key)}
            >
              {entry.key === "home" ? "Home" : "About"}
            </a>
          ))}
        </nav>
        <div className="cv-header-actions">
          <button
            type="button"
            className="cv-icon-button"
            aria-label="Share store"
            disabled={sharing}
            onClick={() => void share()}
          >
            <ShopfrontIcon name="share" />
          </button>
          {bag !== null ? (
            <button
              type="button"
              className="cv-icon-button cv-bag"
              data-shopfront-bag=""
              aria-label={`Bag, ${bag} ${bag === 1 ? "item" : "items"}`}
              onClick={() => commerce?.setBagOpen(true)}
            >
              <ShopfrontIcon name="bag" />
              <span className="cv-bag-count" aria-hidden="true">
                {bag}
              </span>
            </button>
          ) : null}
          {enquiryHref ? (
            <WhatsAppLink
              href={enquiryHref}
              className="cv-btn cv-btn-solid cv-header-whatsapp"
              label="Enquire on WhatsApp"
            >
              <span>Enquire on WhatsApp</span>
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

export function ShopfrontHero({
  snapshot,
  headline,
  tagline,
  cover,
  browse,
  domain,
}: {
  snapshot: StorefrontClientSnapshot
  headline: ReactNode
  tagline: ReactNode
  cover: { url: string } | null
  /** The page lists the catalog, so Browse has somewhere to go. */
  browse: boolean
  domain: string
}) {
  const facts = shopfrontFacts(snapshot)
  const { enquiryHref } = useShopfrontEnquiry(domain)
  const browsable = browse && snapshot.resources.catalog.items.length > 0
  const photos = snapshot.resources.catalog.items
    .filter((item) => item.photoUrl)
    .slice(0, 3)
  const media = cover ? (
    <div className="cv-mosaic cv-mosaic-1">
      <div className="cv-mosaic-tile">
        <img src={cover.url} alt="" width={1200} height={900} />
      </div>
    </div>
  ) : photos.length ? (
    // The same photos are named in the grid below, so these stay decorative.
    <div className={`cv-mosaic cv-mosaic-${photos.length}`} aria-hidden="true">
      {photos.map((item) => (
        <div className="cv-mosaic-tile" key={item.id}>
          <img src={item.photoUrl ?? ""} alt="" loading="lazy" />
        </div>
      ))}
    </div>
  ) : null
  const chips = [
    facts.pickup ? (
      <li key="pickup">
        <ShopfrontIcon name="pin" />
        Pickup
      </li>
    ) : null,
    facts.delivery ? (
      <li key="delivery">
        <ShopfrontIcon name="truck" />
        Delivery
      </li>
    ) : null,
    facts.countLabel ? (
      <li key="count">
        <ShopfrontIcon name="spark" />
        {facts.countLabel}
      </li>
    ) : null,
  ].filter(Boolean)
  return (
    <div className={`cv-hero${media ? "" : " cv-hero-solo"}`}>
      <div className="cv-hero-copy">
        {chips.length ? <ul className="cv-facts">{chips}</ul> : null}
        <h1>{headline}</h1>
        <p className="cv-lede">{tagline}</p>
        {browsable || enquiryHref ? (
          <div className="cv-cta-row">
            {browsable ? (
              <a className="cv-btn cv-btn-solid" href="#collection">
                {facts.browseLabel}
                <ShopfrontIcon name="arrow" />
              </a>
            ) : null}
            {enquiryHref ? (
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
      {media}
    </div>
  )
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
  const { steps } = shopfrontFacts(snapshot)
  const photo = snapshot.resources.catalog.items.find((item) => item.photoUrl)
  const media = cover ? (
    <img src={cover.url} alt="" width={1200} height={900} />
  ) : photo?.photoUrl ? (
    <img src={photo.photoUrl} alt={photo.name} loading="lazy" />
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
      {steps.length ? (
        <div className="cv-steps">
          <h2>How ordering works</h2>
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
      ) : null}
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
        <button
          type="button"
          className="cv-btn cv-btn-line"
          disabled={sharing}
          onClick={() => void share()}
        >
          <ShopfrontIcon name="share" />
          Share
        </button>
        <ShareNotice
          notice={notice}
          manualLink={manualLink}
          publicUrl={publicUrl}
        />
      </div>
    </div>
  )
}
