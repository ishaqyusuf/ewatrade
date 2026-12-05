import { describe, expect, test } from "bun:test"
import type {
  PublicCatalogItem,
  StorefrontResources,
} from "@ewatrade/storefront-contracts/resources"
// Relative on purpose: the templates package depends on this one, and the
// fixtures module only imports contract types.
import {
  GOLDEN_FIXTURE_NAMES,
  type GoldenFixtureName,
  goldenFixture,
} from "../../storefront-templates/src/golden-fixtures"
import {
  serializeJsonLd,
  storefrontJsonLd,
  structuredDataPrice,
} from "./structured-data"

// biome-ignore lint/suspicious/noExplicitAny: assertions walk parsed JSON-LD of arbitrary shape.
type Node = Record<string, any>
const DOMAIN = "ewatrade.com"

function build(
  resources: StorefrontResources,
  pageKey = "home",
  after?: string,
) {
  const value = storefrontJsonLd({
    resources,
    platformDomain: DOMAIN,
    pageKey,
    after,
  })
  const text = serializeJsonLd(value)
  const parsed = JSON.parse(text) as { "@context": string; "@graph": Node[] }
  expect(parsed).toEqual(value as never)
  return { text, parsed, graph: parsed["@graph"] }
}
const ofType = (graph: Node[], type: string) =>
  graph.find((node) => node["@type"] === type) as Node
const withItem = (name: GoldenFixtureName, index: number) => {
  const { resources } = goldenFixture(name)
  return {
    ...resources,
    catalog: {
      ...resources.catalog,
      highlightedItem: resources.catalog.items[index] as PublicCatalogItem,
    },
  }
}

/** Google Rich Results required fields for the types this module emits. */
function expectRichResultsFields(graph: Node[]) {
  const org = ofType(graph, "Organization")
  expect(org.name).toBeTruthy()
  expect(org.url).toMatch(/^https:\/\//)
  for (const node of graph) {
    if (node["@type"] === "BreadcrumbList") {
      expect(node.itemListElement.length).toBeGreaterThan(1)
      node.itemListElement.forEach((crumb: Node, index: number) => {
        expect(crumb.position).toBe(index + 1)
        expect(crumb.name).toBeTruthy()
        expect(crumb.item).toMatch(/^https:\/\//)
      })
    }
    const entity = node.mainEntity
    if (entity?.["@type"] === "ItemList")
      entity.itemListElement.forEach((entry: Node, index: number) => {
        expect(entry.position).toBe(index + 1)
        expect(entry.url).toMatch(/^https:\/\//)
      })
    if (entity?.["@type"] === "Product" || entity?.["@type"] === "Service") {
      expect(entity.name).toBeTruthy()
      const offers = [entity.offers ?? []].flat()
      for (const offer of offers) {
        expect(typeof offer.price).toBe("number")
        expect(offer.priceCurrency).toMatch(/^[A-Z]{3}$/)
        if (offer.availability)
          expect(offer.availability).toMatch(/^https:\/\/schema\.org\//)
      }
    }
  }
}

describe("every golden fixture", () => {
  for (const name of GOLDEN_FIXTURE_NAMES) {
    test(`${name}: home, about and every item page parse and carry required fields`, () => {
      const { resources } = goldenFixture(name)
      const home = build(resources)
      expectRichResultsFields(home.graph)
      expect(ofType(home.graph, "WebSite").name).toBe(resources.business.name)
      const list = ofType(home.graph, "CollectionPage").mainEntity
      expect(list.itemListElement).toHaveLength(resources.catalog.items.length)
      expectRichResultsFields(build(resources, "about").graph)
      resources.catalog.items.forEach((_, index) => {
        const page = build(withItem(name, index))
        expectRichResultsFields(page.graph)
        expect(ofType(page.graph, "ItemPage")).toBeTruthy()
        expect(ofType(page.graph, "BreadcrumbList")).toBeTruthy()
      })
      // Nothing private: no chat tokens, no internal option/photo/category ids.
      expect(home.text).not.toMatch(/chatToken|formId|-photo-|"cat-/)
    })
  }
})

test("prices are major units from the currency helper, and zero stays 0", () => {
  expect(structuredDataPrice(250_000)).toBe(2500)
  expect(structuredDataPrice(125_050)).toBe(1250.5)
  expect(structuredDataPrice(0)).toBe(0)
  const free = build(withItem("stock-and-variants", 3)).graph
  expect(ofType(free, "ItemPage").mainEntity.offers.price).toBe(0)
})

test("availability follows public stock and never claims unknown stock", () => {
  const variants = ofType(
    build(withItem("stock-and-variants", 0)).graph,
    "ItemPage",
  ).mainEntity
  expect(variants["@type"]).toBe("Product")
  expect(variants.image).toHaveLength(3)
  expect(variants.offers.map((offer: Node) => offer.availability)).toEqual([
    "https://schema.org/OutOfStock",
    "https://schema.org/LimitedAvailability",
    "https://schema.org/InStock",
    "https://schema.org/InStock",
    "https://schema.org/InStock",
    "https://schema.org/InStock",
  ])
  expect(variants.offers[1]).toMatchObject({ name: "Size 41", price: 12_500 })
  const soldOut = ofType(
    build(withItem("stock-and-variants", 1)).graph,
    "ItemPage",
  )
  expect(soldOut.mainEntity.offers.availability).toBe(
    "https://schema.org/OutOfStock",
  )
  const madeToOrder = ofType(
    build(withItem("stock-and-variants", 2)).graph,
    "ItemPage",
  )
  expect(madeToOrder.mainEntity.offers.availability).toBe(
    "https://schema.org/MadeToOrder",
  )
  // No tracked stock on an ordinary item: availability is left out, not invented.
  const plain = ofType(build(withItem("mixed-catalog", 0)).graph, "ItemPage")
  expect(plain.mainEntity.offers?.availability).toBeUndefined()
})

test("services are Service; an Ask-for-price service has no offer", () => {
  const priced = ofType(
    build(withItem("services-only", 0)).graph,
    "ItemPage",
  ).mainEntity
  expect(priced).toMatchObject({
    "@type": "Service",
    offers: { price: 4500, priceCurrency: "NGN" },
  })
  expect(priced.offers.availability).toBeUndefined()
  expect(priced.provider).toEqual({
    "@id": "https://freshfold-laundry.ewatrade.com/#business",
  })
  const ask = ofType(
    build(withItem("services-only", 4)).graph,
    "ItemPage",
  ).mainEntity
  expect(ask["@type"]).toBe("Service")
  expect(ask.offers).toBeUndefined()
})

test("item breadcrumbs follow the category; about and shop pages are nested too", () => {
  const item = build(withItem("mixed-catalog", 0)).graph
  const trail = ofType(item, "BreadcrumbList").itemListElement.map(
    (crumb: Node) => crumb.name,
  )
  expect(trail[0]).toBe(goldenFixture("mixed-catalog").resources.business.name)
  expect(trail.at(-1)).toBe(
    goldenFixture("mixed-catalog").resources.catalog.items[0]?.name,
  )
  expect(trail.length).toBeGreaterThanOrEqual(2)
  const about = ofType(
    build(goldenFixture("single-item").resources, "about").graph,
    "BreadcrumbList",
  )
  expect(about.itemListElement.at(-1)).toMatchObject({ name: "About" })
  const shop = build(goldenFixture("mixed-catalog").resources, "shop").graph
  expect(ofType(shop, "CollectionPage").url).toMatch(/\/shop$/)
  expect(ofType(shop, "BreadcrumbList").itemListElement.at(-1).name).toBe(
    "Shop",
  )
  // The plain home page is not nested: no breadcrumb.
  expect(
    ofType(
      build(goldenFixture("single-item").resources).graph,
      "BreadcrumbList",
    ),
  ).toBeUndefined()
})

test("organization carries public contact and absolute photo URLs only", () => {
  const { graph } = build(goldenFixture("mixed-catalog").resources)
  expect(ofType(graph, "Organization").contactPoint.telephone).toBe(
    "+2348000000000",
  )
  const noPhone = goldenFixture("single-item").resources
  const quiet = build({
    ...noPhone,
    contact: { chatToken: "secret", whatsAppPhone: null },
  })
  expect(ofType(quiet.graph, "Organization").contactPoint).toBeUndefined()
  expect(quiet.text).not.toContain("secret")
  const page = ofType(
    build(withItem("long-names", 0)).graph,
    "ItemPage",
  ).mainEntity
  for (const url of page.image)
    expect(url).toMatch(/^https:\/\/.+\/qa-fixtures\//)
})

test("merchant text cannot close the script element and round-trips exactly", () => {
  const { resources } = goldenFixture("single-item")
  const hostile = "Bread </script><script>alert(1)</script> & <!-- \u2028"
  const { text, graph } = build({
    ...resources,
    business: { ...resources.business, name: hostile, description: hostile },
  })
  expect(text).not.toMatch(/<|>|&|\u2028/)
  expect(ofType(graph, "Organization").name).toBe(hostile)
})

test("empty catalog still describes the business with an empty list", () => {
  const { graph } = build(goldenFixture("empty-catalog").resources)
  expect(ofType(graph, "CollectionPage").mainEntity).toMatchObject({
    "@type": "ItemList",
    numberOfItems: 0,
    itemListElement: [],
  })
})

test("organization names the live logo as an absolute URL, and none without one", () => {
  const resources = goldenFixture("single-item").resources
  const logo = {
    id: "bl0123456789abcdef",
    layout: "mark" as const,
    width: 512,
    height: 512,
    src: "/api/brand/logos/bl0123456789abcdef/logo.png",
    markSrc: "/api/brand/logos/bl0123456789abcdef/mark-192.png",
    appleTouchIconSrc:
      "/api/brand/logos/bl0123456789abcdef/apple-touch-icon.png",
    faviconSrc: "/api/brand/logos/bl0123456789abcdef/favicon-32.png",
    faviconIcoSrc: "/api/brand/logos/bl0123456789abcdef/favicon.ico",
  }
  const withLogo = build({
    ...resources,
    business: { ...resources.business, logo },
  })
  expect(ofType(withLogo.graph, "Organization").logo).toMatch(
    /^https:\/\/[^/]+\/api\/brand\/logos\/bl0123456789abcdef\/logo\.png$/,
  )
  expect(ofType(build(resources).graph, "Organization").logo).toBeUndefined()
})
