"use client"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Button,
} from "@ewatrade/ui"

import { storefrontDesignAsset } from "@ewatrade/storefront-runtime/design-assets"
import type { StorefrontClientSnapshot } from "@ewatrade/storefront-runtime/server"
import type { ReactNode } from "react"
import type { SectionInstance } from "../../../storefront-contracts/src/manifest"
import {
  MarketHallCounter,
  MarketHallFloor,
  marketHallSplit,
} from "../market-hall/render"
import {
  ServiceConciergeCollection,
  ServiceConciergeFaq,
  ServiceConciergeStory,
} from "../service-concierge/render"
import { CommerceCollection, TemplateActions } from "../shared/commerce"
import { AssemblyIntro, isAssembly } from "./assembly"
import { AtelierIntro, isAtelier } from "./atelier"
import {
  portableFamily,
  portableSection,
  portableSectionKind,
  portableTemplateName,
} from "./catalog"
import { type CanvasEditing, Copy } from "./copy"
import { Rotation, phraseKeys } from "./rotation"
import {
  ShopfrontContact,
  ShopfrontHero,
  ShopfrontSteps,
  ShopfrontStory,
  isShopfront,
  shopfrontFacts,
  shopfrontOrderInHero,
} from "./shopfront"
import { ShopfrontCollection } from "./shopfront-collection"
import { ShopfrontOrderCard } from "./shopfront-order"
import {
  SwatchbookActions,
  SwatchbookCollection,
  SwatchbookIntro,
  isSwatchbook,
} from "./swatchbook"

/** Shared section render: library previews, editor and published pages use the same markup. */
export function CanvasSection({
  section,
  snapshot,
  domain,
  customerChatOrigin = "",
  after,
  editing,
  thumbnail = false,
  syncUrl = false,
}: {
  section: SectionInstance
  snapshot: StorefrontClientSnapshot
  domain: string
  customerChatOrigin?: string
  after?: string
  editing?: CanvasEditing
  thumbnail?: boolean
  syncUrl?: boolean
}) {
  const kind = portableSectionKind(section.type)
  const source =
    section.source?.templateKey ?? snapshot.composition.template.key
  const family = portableFamily(source)
  const definition = portableSection(section.type)
  const label = `${definition?.label ?? "Section"} • ${portableTemplateName(source)}`
  const { business } = snapshot.resources
  // Published pages only: the editor and library previews keep every field visible.
  const live = !editing && !thumbnail
  const fieldDefault = (field: string) =>
    definition?.fields.find((entry) => entry.key === field)?.default
  const untouched = (field: string) =>
    String(section.settings[field] ?? "") === String(fieldDefault(field) ?? "")
  const copy = (field: string, fallback = "", multiline = false) => (
    <Copy
      section={section}
      field={field}
      fallback={fallback}
      editing={editing}
      multiline={multiline}
    />
  )
  const cover = storefrontDesignAsset(section.settings.cover)
  const concierge = snapshot.composition.template.key === "service-concierge"
  const swatchbook = isSwatchbook(snapshot.composition.template, source)
  const assembly = isAssembly(snapshot.composition.template, source)
  const atelier = isAtelier(snapshot.composition.template, source)
  const shopfront = isShopfront(snapshot.composition.template, source)
  const pageSections =
    snapshot.composition.pages.find((page) =>
      page.sections.some((entry) => entry.id === section.id),
    )?.sections ?? []
  const onPage = (wanted: string) =>
    pageSections.some(
      (entry) => entry.visible && portableSectionKind(entry.type) === wanted,
    )
  // Store-shape 02: a small store is shopped from the hero's Order card, so
  // the grid and the contact card beside it step aside. Library thumbnails
  // load a slice of the catalog and keep the regular layout.
  const orderInHero =
    shopfront && !thumbnail && onPage("intro") && shopfrontOrderInHero(snapshot)
  let body: ReactNode
  if (swatchbook && kind === "intro") {
    body = (
      <SwatchbookIntro
        headline={
          editing
            ? copy("headline", business.name)
            : String(section.settings.headline || business.name)
        }
        tagline={copy("tagline", business.description ?? "", true)}
        cover={cover?.url}
        browse={onPage("collection")}
      />
    )
  } else if (swatchbook && kind === "collection") {
    const catalog = snapshot.resources.catalog
    body = (
      <SwatchbookCollection
        key={JSON.stringify([
          catalog.category,
          catalog.subcategory,
          catalog.query,
          after,
        ])}
        domain={domain}
        syncUrl={syncUrl && live}
        heading={
          live && untouched("heading") ? "Our services" : copy("heading")
        }
        requestHeading={
          live && untouched("request-heading")
            ? "Request details"
            : copy("request-heading")
        }
        showCategories={section.settings["show-categories"] === true}
        after={after}
      />
    )
  } else if ((atelier || assembly) && kind === "intro") {
    const Intro = assembly ? AssemblyIntro : AtelierIntro
    body = (
      <Intro
        headline={
          editing
            ? copy("headline", business.name)
            : String(section.settings.headline || business.name)
        }
        tagline={copy("tagline", business.description ?? "", true)}
        browse={pageSections.some(
          (entry) => entry.visible && entry.type === `${source}-collection`,
        )}
        cover={untouched("cover") ? undefined : cover?.url}
      />
    )
  } else if (shopfront && kind === "intro") {
    body = (
      <ShopfrontHero
        snapshot={snapshot}
        headline={copy("headline", business.name)}
        tagline={copy("tagline", business.description ?? "", true)}
        cover={cover ?? null}
        browse={onPage("collection")}
        order={
          orderInHero ? (
            <ShopfrontOrderCard
              facts={shopfrontFacts(snapshot).store}
              domain={domain}
              syncUrl={syncUrl && !editing && !thumbnail}
            />
          ) : undefined
        }
        domain={domain}
      />
    )
  } else if (shopfront && orderInHero && kind === "collection") {
    // The Order card lists the catalog; this slot says how ordering works.
    const { steps, store } = shopfrontFacts(snapshot)
    if (!steps.length || !store.total) return null
    body = <ShopfrontSteps snapshot={snapshot} />
  } else if (shopfront && orderInHero && kind === "contact" && !editing) {
    return null
  } else if (shopfront && kind === "story") {
    const showStory = !(
      live &&
      !section.settings.tagline &&
      !business.description
    )
    if (!showStory && !shopfrontFacts(snapshot).steps.length) return null
    body = (
      <ShopfrontStory
        snapshot={snapshot}
        eyebrow={business.name}
        headline={copy("headline", "Our story")}
        story={copy(
          "tagline",
          live
            ? (business.description ?? "")
            : editing
              ? "Tell your story…"
              : "",
          true,
        )}
        cover={cover ?? null}
        showStory={showStory}
      />
    )
  } else if ((shopfront || assembly) && kind === "contact")
    body = (
      <ShopfrontContact
        snapshot={snapshot}
        heading={copy("heading")}
        cta={copy("cta", "Message us")}
        ctaText={String(section.settings.cta || "Message us")}
        domain={domain}
        editing={!!editing}
      />
    )
  else if (concierge && kind === "story")
    body = (
      <ServiceConciergeStory
        headline={copy("headline", "Our story")}
        story={copy(
          "tagline",
          business.description ?? (editing ? "Tell your story…" : ""),
          true,
        )}
      />
    )
  // The editor keeps the plain-text FAQ so questions stay directly editable.
  else if (concierge && kind === "faq" && !editing)
    body = (
      <ServiceConciergeFaq
        heading={copy("heading")}
        entries={["one", "two", "three"].map((n) => ({
          id: n,
          question: String(section.settings[`question-${n}`] ?? ""),
          answer: String(section.settings[`answer-${n}`] ?? ""),
        }))}
      />
    )
  else if (
    kind === "story" &&
    live &&
    !section.settings.tagline &&
    !business.description
  )
    // Nothing real to tell: no empty "Our story" heading on a published page.
    return null
  else if (kind === "intro" || kind === "story")
    body = (
      <div className={cover || assembly ? "cv-split" : ""}>
        <div>
          {kind === "intro" && family !== "catalog" ? (
            <p className="cv-eyebrow">{business.name}</p>
          ) : null}
          {kind === "intro" ||
          (snapshot.composition.template.key === "service-concierge" &&
            section.type.endsWith("-story")) ? (
            <h1>{copy("headline", business.name)}</h1>
          ) : (
            <h2>{copy("headline", "Our story")}</h2>
          )}
          <p className="cv-lede">
            {copy(
              "tagline",
              kind === "intro" || live
                ? (business.description ?? "")
                : editing
                  ? "Tell your story…"
                  : "",
              true,
            )}
          </p>
        </div>
        {cover ? (
          <img src={cover.url} alt="" width={1200} height={560} />
        ) : assembly ? (
          <div aria-hidden="true" className="as-poster as-form-3" />
        ) : null}
      </div>
    )
  else if (kind === "rotate") {
    // Published pages never show the template's generic phrases ("everyday
    // needs"): untouched filler becomes the shop's categories, or is hidden.
    const filler = live && phraseKeys.every((key) => untouched(key))
    const categories = filler
      ? snapshot.resources.catalog.categories
          .map((category) => category.name)
          .slice(0, phraseKeys.length)
      : undefined
    // Too few categories to rotate: keep the page's main heading, plainly.
    body =
      categories && categories.length < 2 ? (
        <h1>
          About{swatchbook ? <br /> : " "}
          {business.name}
        </h1>
      ) : (
        <Rotation
          section={section}
          editing={editing}
          thumbnail={thumbnail}
          phrasesOverride={categories}
          iconPause={shopfront || swatchbook || assembly}
        />
      )
  } else if (section.type === "service-concierge-collection")
    body = (
      <ServiceConciergeCollection
        domain={domain}
        headline={!editing && untouched("headline") ? null : copy("headline")}
        description={!editing && untouched("tagline") ? null : copy("tagline")}
        enquiryHeading={
          !editing && untouched("request-heading")
            ? null
            : copy("request-heading")
        }
        after={after}
      />
    )
  else if (kind === "floor")
    body = (
      <MarketHallFloor
        section={section}
        copy={copy}
        after={after}
        editing={!!editing}
      />
    )
  else if (kind === "counter") {
    // Live pages omit an empty strip; the editor keeps it selectable.
    if (
      !editing &&
      !thumbnail &&
      !marketHallSplit(snapshot.resources.catalog.items).counter.length
    )
      return null
    body = (
      <MarketHallCounter section={section} copy={copy} editing={!!editing} />
    )
  } else if (kind === "collection") {
    // The generic default names what this business actually lists.
    // Hosts may not send counts; a complete, unfiltered page is its own count.
    const catalog = snapshot.resources.catalog
    const complete =
      !catalog.nextCursor &&
      !catalog.hasHiddenItems &&
      !catalog.category &&
      !catalog.query?.q &&
      !catalog.query?.availability
    const counts =
      catalog.offeringCounts ??
      (complete && catalog.items.length
        ? {
            products: catalog.items.filter((item) => item.kind === "PRODUCT")
              .length,
            services: catalog.items.filter((item) => item.kind === "SERVICE")
              .length,
          }
        : undefined)
    const collectionHeading =
      assembly && live && untouched("heading")
        ? "The collection"
        : live &&
            untouched("heading") &&
            fieldDefault("heading") === "Products & services" &&
            counts &&
            (counts.products === 0) !== (counts.services === 0)
          ? counts.products
            ? "Products"
            : "Services"
          : String(section.settings.heading)
    body =
      shopfront || atelier || assembly ? (
        <ShopfrontCollection
          snapshot={snapshot}
          syncUrl={syncUrl && !editing && !thumbnail}
          domain={domain}
          heading={collectionHeading}
          headingContent={live ? collectionHeading : copy("heading")}
          showCategories={section.settings["show-categories"] === true}
          after={after}
        />
      ) : (
        <CommerceCollection
          syncUrl={syncUrl && !editing && !thumbnail}
          domain={domain}
          kind={family === "desk" ? "services" : "retail"}
          heading={collectionHeading}
          headingContent={live ? collectionHeading : copy("heading")}
          requestHeading={String(section.settings["request-heading"])}
          requestHeadingContent={copy("request-heading")}
          showCategories={section.settings["show-categories"] === true}
          after={after}
          customerChatOrigin={customerChatOrigin}
        />
      )
  } else if (kind === "faq") {
    // Published pages show only questions the business wrote; template filler
    // ("How do I request a service?" on a shop with no services) is hidden.
    const questions = ["one", "two", "three"].filter(
      (n) =>
        !live ||
        (section.settings[`question-${n}`] &&
          !(untouched(`question-${n}`) && untouched(`answer-${n}`))),
    )
    if (!questions.length) return null
    body = (
      <div className="cv-faq-layout">
        <h2>{copy("heading")}</h2>
        {shopfront || atelier || swatchbook || assembly ? (
          <Accordion
            multiple
            defaultValue={editing || thumbnail ? questions : []}
          >
            {questions.map((n) => (
              <AccordionItem key={n} value={n}>
                <AccordionTrigger>
                  {copy(`question-${n}`, editing ? "Your question" : "")}
                </AccordionTrigger>
                <AccordionContent>
                  <p>
                    {copy(`answer-${n}`, editing ? "Your answer" : "", true)}
                  </p>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        ) : (
          <div>
            {questions.map((n) => (
              <details key={n} open={!!editing || thumbnail}>
                <summary>
                  {copy(`question-${n}`, editing ? "Your question" : "")}
                </summary>
                <p>{copy(`answer-${n}`, editing ? "Your answer" : "", true)}</p>
              </details>
            ))}
          </div>
        )}
      </div>
    )
  } else if (kind === "quotes") {
    const quotes = ["one", "two", "three"].filter(
      (n) => editing || thumbnail || section.settings[`quote-${n}`],
    )
    if (!quotes.length) return null
    body = (
      <>
        <h2>{copy("heading")}</h2>
        <div className="cv-quotes">
          {quotes.map((n) => (
            <blockquote key={n}>
              <p>
                {copy(
                  `quote-${n}`,
                  editing || thumbnail ? "Add a real customer quote…" : "",
                  true,
                )}
              </p>
              <cite>
                {copy(`name-${n}`, editing || thumbnail ? "Customer name" : "")}
              </cite>
            </blockquote>
          ))}
        </div>
      </>
    )
  } else if (kind === "contact")
    body = (
      <div className="cv-contact">
        <div>
          <h2>{copy("heading")}</h2>
          <p>{business.name}</p>
          <p>{domain}</p>
        </div>
        <div>
          <span className="cv-cta-label">{copy("cta")}</span>
          {swatchbook ? (
            <SwatchbookActions domain={domain} />
          ) : (
            <TemplateActions domain={domain} />
          )}
        </div>
      </div>
    )
  else return null
  return (
    <section
      className={`cv-section cv-${kind} cv-${family}${editing?.selectedId === section.id ? " cv-selected" : ""}`}
      data-section-id={section.id}
      data-source-template={source}
      data-source-version={section.source?.templateVersion}
      aria-label={label}
      tabIndex={editing ? 0 : undefined}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && event.key === "Enter")
          editing?.onSelect(section.id)
      }}
      onClick={() => editing?.onSelect(section.id)}
    >
      {editing ? (
        <Button
          variant="ghost"
          type="button"
          className="cv-section-label"
          onClick={() => editing.onSelect(section.id)}
        >
          {label}
        </Button>
      ) : null}
      <div className="cv-wrap">{body}</div>
    </section>
  )
}
