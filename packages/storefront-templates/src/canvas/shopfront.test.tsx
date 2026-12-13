import { expect, test } from "bun:test"
import type { StorefrontClientSnapshot } from "@ewatrade/storefront-runtime/server"
import { renderToStaticMarkup } from "react-dom/server"
import {
  type GoldenFixtureName,
  goldenFixture,
  withGoldenTheme,
} from "../golden-fixtures"
import { defaultComposition, getTemplateManifest } from "../registry"
import { StorefrontTemplate } from "../render"
import { isAssembly } from "./assembly"
import { shopfrontFacts } from "./shopfront"

function snapshot(
  name: GoldenFixtureName,
  template = { key: "catalog-v4", version: "2.0.0" },
  patch: (value: StorefrontClientSnapshot) => StorefrontClientSnapshot = (
    value,
  ) => value,
): StorefrontClientSnapshot {
  const fixture = goldenFixture(name)
  const manifest = getTemplateManifest({ template }, "render")
  return patch({
    mode: "live",
    locale: "en-NG",
    currencyCode: "NGN",
    composition: withGoldenTheme(defaultComposition(manifest), fixture),
    resources: fixture.resources,
    capabilities: fixture.capabilities,
  })
}
const render = (value: StorefrontClientSnapshot, pageKey = "home") =>
  renderToStaticMarkup(
    <StorefrontTemplate
      snapshot={value}
      domain="ada.ewatrade-storefront.localhost"
      customerChatOrigin=""
      pageKey={pageKey}
    />,
  )

test("facts come from the loaded store: fulfilment, counts and ordering steps", () => {
  const mixed = shopfrontFacts(snapshot("mixed-catalog"))
  expect(mixed.countLabel).toBe("40 products")
  expect(mixed.fulfilmentLabel).toBe("Pickup & delivery")
  expect(mixed.steps.map((step) => step.title)).toEqual([
    "Browse the products",
    "Message us on WhatsApp",
    "Pickup & delivery",
  ])
  // A laundry with no product commerce: no fulfilment claim, services wording.
  const laundry = shopfrontFacts(snapshot("services-only"))
  expect(laundry.countLabel).toBe("5 services")
  expect(laundry.fulfilmentLabel).toBeNull()
  expect(laundry.browseLabel).toBe("See services")
  expect(laundry.steps.map((step) => step.title)).toEqual([
    "Choose a service",
    "Message us on WhatsApp",
  ])
  // A free-plan cap hides items, so no total is claimed.
  expect(shopfrontFacts(snapshot("free-plan-limit")).countLabel).toBeNull()
  // No channel and no fulfilment: one step is not a "how it works".
  const quiet = shopfrontFacts(
    snapshot("services-only", undefined, (value) => ({
      ...value,
      capabilities: {
        ...value.capabilities,
        whatsappEnquiry: { available: false, reason: "Off." },
        serviceRequest: { available: false, reason: "Off." },
      },
    })),
  )
  expect(quiet.steps).toEqual([])
})

test("Catalog renders the shopfront with counted chips and service requests", () => {
  const home = render(snapshot("mixed-catalog"))
  expect(home).toContain("cv-shopfront")
  expect(home).toContain("--cv-on-accent:#ffffff")
  expect(home).toContain("Shop all 40")
  expect(home).toContain('aria-label="Categories"')
  expect(home).toContain('aria-label="Next photo"')
  expect(home).toContain('aria-label="List view"')
  expect(home).toMatch(/Fabrics<span>10<\/span>/)
  expect(home).toContain('data-slot="input-group-control"')
  expect(home.match(/data-slot="select-trigger"/g)).toHaveLength(2)
  expect(home).toContain('aria-label="Enquire on WhatsApp"')
  const services = render(snapshot("services-only"))
  // Five services: picked in the hero's Book a service card.
  expect(services).toContain("Book a service")
  expect(services).toContain('data-slot="radio-group"')
  expect(services.match(/data-slot="radio-group-item"/g)).toHaveLength(5)
  // The description mentions pickup; only the commerce flags make a chip.
  expect(services).not.toContain("Pickup</li>")
  expect(services).not.toContain("Pickup &amp; delivery ·")
  const about = render(snapshot("mixed-catalog"), "about")
  expect(about).toContain("How ordering works")
  expect(about).toContain("Message us on WhatsApp")
})

test("no WhatsApp action when enquiries are not allowed", () => {
  const html = render(
    snapshot("mixed-catalog", undefined, (value) => ({
      ...value,
      capabilities: {
        ...value.capabilities,
        whatsappEnquiry: { available: false, reason: "Off." },
      },
    })),
  )
  expect(html).not.toContain("wa.me")
  expect(html).not.toContain("Enquire on WhatsApp")
})

test("an empty catalog is a tinted card without counts", () => {
  const html = render(snapshot("empty-catalog"))
  expect(html).toContain('class="cv-order cv-order-empty"')
  expect(html).toContain("Ask what&#x27;s coming")
  expect(html).not.toContain("Browse products")
  expect(html).not.toContain("0 products")
})

const atelier = { key: "retail-editorial", version: "2.0.0" }

test("Atelier pairs shoppable placeholders above the grid without a sample cover", () => {
  const home = render(snapshot("no-photos", atelier))
  expect(home).toContain("cv-atelier")
  expect(home).toContain('class="at-portrait"')
  expect(home).toContain('class="at-inset"')
  expect(home).toContain('aria-label="Next feature"')
  expect(home).toContain('aria-label="Search collection"')
  expect(home).toContain('class="cv-grid"')
  expect(home).toContain("sf-tile-initials")
  expect(home).not.toContain("data:image/")
  expect(home).not.toContain("cv-hero")
  const single = render(snapshot("single-item", atelier))
  expect(single).toContain('class="at-portrait"')
  expect(single).not.toContain('class="at-inset"')
  expect(single).not.toContain('aria-label="Next feature"')
  expect(single).not.toContain('aria-label="Search collection"')
})

test("the header and shared listing agree on the search threshold", () => {
  for (const template of [atelier, { key: "catalog-v4", version: "2.0.0" }]) {
    for (const size of [6, 7]) {
      const value = snapshot("no-photos", template)
      const catalog = value.resources.catalog
      catalog.items = catalog.items.slice(0, size)
      catalog.offeringCounts = { products: size, services: 0 }
      const html = render(value)
      expect(html.includes('aria-label="Search and filters"')).toBe(size === 7)
      expect(html.includes('aria-label="Search collection"')).toBe(
        template === atelier && size === 7,
      )
    }
  }
})

test("Atelier respects custom covers, hidden collections and empty stores", () => {
  const value = snapshot("no-photos", atelier)
  const sections = value.composition.pages.find(
    (page) => page.key === "home",
  )?.sections
  const intro = sections?.find(
    (section) => section.type === "retail-editorial-intro",
  )
  const collection = sections?.find(
    (section) => section.type === "retail-editorial-collection",
  )
  if (!intro || !collection) throw new Error("Missing retail sections")
  intro.settings.cover = "design-indigo"
  intro.settings.headline = "The evening edit"
  const home = render(value)
  expect(home).toContain("data:image/svg+xml")
  expect(home).toContain("The evening <em>edit</em>")
  expect(home).toContain('class="at-inset"')
  collection.visible = false
  const hidden = render(value)
  expect(hidden).not.toContain('href="#collection"')
  expect(hidden).not.toContain('class="at-inset"')
  expect(hidden).not.toContain('aria-label="Search collection"')
  const empty = render(snapshot("empty-catalog", atelier))
  expect(empty).toContain("The collection is being prepared")
  expect(empty).not.toContain('class="at-portrait"')
  expect(render(value, "about")).not.toContain('class="at-spread')
})

const assembly = { key: "component-editorial", version: "2.0.0" }

test("Assembly scopes the shoppable cover to its version and native sections", () => {
  expect(isAssembly(assembly)).toBe(true)
  expect(isAssembly({ ...assembly, version: "1.0.0" })).toBe(false)
  expect(isAssembly(assembly, atelier.key)).toBe(false)
  const home = render(snapshot("no-photos", assembly))
  expect(home).toContain('class="as-piece as-form-0"')
  expect(home).toContain('class="cv-card as-form-0"')
  expect(home).toContain("The collection")
  expect(home).toContain("sf-tile-initials")
  expect(home).not.toContain("data:image/")
  expect(home).toContain('aria-label="Next feature"')
  expect(home).toContain('data-slot="select-trigger"')
  expect(home).toContain('data-sort-only="true"')
  const about = render(snapshot("no-photos", assembly), "about")
  expect(about).not.toContain("as-scene")
  expect(about).toContain("as-poster")
})

test("Assembly hides unnecessary controls for a single item and an empty shop", () => {
  const single = render(snapshot("single-item", assembly))
  expect(single).toContain('class="as-piece as-form-0"')
  expect(single).not.toContain('aria-label="Next feature"')
  expect(single).not.toContain('aria-label="Search collection"')
  const value = snapshot("no-photos", assembly)
  const catalog = value.resources.catalog
  catalog.items = catalog.items.slice(0, 2)
  catalog.offeringCounts = { products: 2, services: 0 }
  const pair = render(value)
  expect(pair).toContain('aria-label="Search collection"')
  expect(pair).toContain('aria-label="Sort"')
  const empty = render(snapshot("empty-catalog", assembly))
  expect(empty).not.toContain("as-piece")
  expect(empty).not.toContain('href="#collection"')
  expect(empty).not.toContain('aria-label="Sort"')
})

test("Assembly preserves merchant content, stock labels and collection visibility", () => {
  const value = snapshot("stock-and-variants", assembly)
  const sections = value.composition.pages.find(
    (page) => page.key === "home",
  )?.sections
  const intro = sections?.find(
    (section) => section.type === "component-editorial-intro",
  )
  const collection = sections?.find(
    (section) => section.type === "component-editorial-collection",
  )
  if (!intro || !collection) throw new Error("Missing editorial sections")
  intro.settings.cover = "design-indigo"
  intro.settings.headline = "Small editions"
  collection.settings.heading = "Recent work"
  const home = render(value)
  expect(home).toContain("data:image/svg+xml")
  expect(home).toContain("Small editions")
  expect(home).toContain("Recent work")
  expect(home).toContain("/qa-fixtures/photo-")
  expect(home).toContain("Out of stock")
  collection.visible = false
  const hidden = render(value)
  expect(hidden).toContain('class="as-cover"')
  expect(hidden).not.toContain('href="#collection"')
  expect(hidden).not.toContain('aria-label="Next feature"')
  expect(hidden).not.toContain('aria-label="Search collection"')
  expect(render(snapshot("light-brand", assembly))).not.toContain("--as-cover:")
})

test("service desks retain their own chrome", () => {
  for (const key of ["service-concierge", "service-desk"]) {
    const html = render(snapshot("mixed-catalog", { key, version: "2.0.0" }))
    expect(html).not.toContain("cv-shopfront")
    expect(html).not.toContain("--cv-on-accent")
  }
})

test("About, which loads no catalog, never claims the shop is empty", () => {
  const base = snapshot("mixed-catalog")
  const { offeringCounts: _counts, ...catalog } = base.resources.catalog
  const about = shopfrontFacts({
    ...base,
    resources: { ...base.resources, catalog: { ...catalog, items: [] } },
  })
  expect(about.steps[0]?.text).toBe("See what is available and what it costs.")
  const empty = shopfrontFacts(snapshot("empty-catalog"))
  expect(empty.steps[0]?.text ?? "").not.toContain("See what is available")
})

/** A Jawdah-like Tiny store: three photo-less products, pickup, WhatsApp. */
function jawdah(
  patch: (value: StorefrontClientSnapshot) => StorefrontClientSnapshot = (
    value,
  ) => value,
) {
  return snapshot("single-item", undefined, (value) => {
    const base = value.resources.catalog.items[0]
    if (!base) throw new Error("Missing fixture item.")
    const items = (
      [
        ["eggs", "Crate of eggs", 450_000],
        ["broiler", "Broiler chicken", 900_000],
        ["chicks", "Day-old chicks", 85_000],
      ] as const
    ).map(([id, name, price]) => {
      const { photoUrl: _photo, photos: _photos, ...rest } = base
      return {
        ...rest,
        id,
        name,
        category: null,
        priceMinor: price,
        options: [
          {
            id: `${id}-each`,
            name: "Each",
            priceMinor: price,
            currencyCode: "NGN",
            availability: null,
            stock: "unknown" as const,
          },
        ],
      }
    })
    return patch({
      ...value,
      resources: {
        ...value.resources,
        business: { ...value.resources.business, name: "Jawdah Feeds" },
        catalog: {
          ...value.resources.catalog,
          items,
          categories: [],
          offeringCounts: { products: 3, services: 0 },
        },
        commerce: value.resources.commerce
          ? { ...value.resources.commerce, fulfilment: ["pickup"] }
          : undefined,
      },
    })
  })
}

test("a Tiny store is ordered from the hero's Order card, not a Browse button", () => {
  const html = render(jawdah())
  expect(html).toContain("cv-hero-order")
  expect(html).toContain('aria-label="Add Crate of eggs"')
  expect(html).toContain("Order on WhatsApp")
  expect(html).toContain("Send an order")
  expect(html).toContain("Pickup</span>")
  expect(html).toContain("Pick what you need")
  // No grid beside it to scroll to, and no duplicate contact card.
  for (const absent of [
    "Browse products",
    "Shop all",
    'class="cv-grid',
    'href="#collection"',
    "Questions before",
  ])
    expect(html).not.toContain(absent)
})

test("without WhatsApp the order request is the primary action", () => {
  const html = render(
    jawdah((value) => ({
      ...value,
      capabilities: {
        ...value.capabilities,
        whatsappEnquiry: { available: false, reason: "Off." },
      },
    })),
  )
  expect(html).not.toContain("Order on WhatsApp")
  expect(html).toMatch(
    /class="[^"]*cv-btn cv-btn-solid cv-wide[^"]*"[^>]*>Send an order/,
  )
  // Without order requests, the steppers only shape the WhatsApp draft.
  const whatsappOnly = render(
    jawdah((value) => ({
      ...value,
      resources: { ...value.resources, commerce: undefined },
    })),
  )
  expect(whatsappOnly).toContain('aria-label="Add Day-old chicks"')
  expect(whatsappOnly).toContain("Order on WhatsApp")
  expect(whatsappOnly).not.toContain("Send an order")
})

test("Small and Full stores keep the hero and the grid", () => {
  const html = render(snapshot("mixed-catalog"))
  expect(html).not.toContain("cv-hero-order")
  expect(html).toContain('class="cv-grid')
  expect(html).toContain('href="#collection"')
})

test("a photo-light catalog lists rows instead of placeholder tiles", () => {
  const rows = render(snapshot("no-photos"))
  expect(rows).toContain('class="cv-list"')
  expect(rows).not.toContain('class="cv-grid')
  expect(rows).toContain("Ankara tote bag")
  // Two of three items photographed: still a grid.
  expect(render(snapshot("mixed-catalog"))).toContain('class="cv-grid')
})

test("a fully sold-out store says so once, not on every card", () => {
  const html = render(
    snapshot("light-brand", undefined, (value) => ({
      ...value,
      resources: {
        ...value.resources,
        catalog: {
          ...value.resources.catalog,
          items: value.resources.catalog.items.map((item) => ({
            ...item,
            availability: "OUT_OF_STOCK" as const,
          })),
        },
      },
    })),
  )
  expect(html.match(/Everything is sold out right now/g)?.length).toBe(1)
  expect(html).toContain("Ask when it&#x27;s back")
  expect(html).not.toContain(">Out of stock<")
  expect(html).not.toContain("Shop all")
  expect(html).toContain("cv-card-sold")
})

test("About leaves the nav when nothing is written for it; initials stand in for a logo", () => {
  const bare = snapshot("light-brand", undefined, (value) => ({
    ...value,
    resources: {
      ...value.resources,
      business: { ...value.resources.business, description: null },
    },
  }))
  const html = render(bare)
  expect(html).not.toContain('href="/about"')
  expect(html).not.toContain('aria-label="Storefront pages"')
  expect(render(snapshot("light-brand"))).toContain('href="/about"')
  expect(html).toContain("AF")
})

test("the photo grid offers quantities only for purchasable options", () => {
  const variants =
    goldenFixture("stock-and-variants").resources.catalog.items[0]
  if (!variants) throw new Error("Missing variant product")
  const html = render(
    snapshot("mixed-catalog", undefined, (value) => {
      const catalog = value.resources.catalog
      return {
        ...value,
        resources: {
          ...value.resources,
          catalog: { ...catalog, items: [variants, ...catalog.items.slice(1)] },
        },
      }
    }),
  )
  expect(html).toContain('aria-label="Choose quantity for Leather slides"')
  expect(html.match(/class="[^"]*cv-add cv-icon-button[^"]*"/g)).toHaveLength(1)
  expect(html).toContain('aria-label="Search and filters"')
  expect(render(snapshot("no-photos"))).not.toContain('aria-label="Next photo"')
})
