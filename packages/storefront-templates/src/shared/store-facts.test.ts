import { expect, test } from "bun:test"
import type { StorefrontClientSnapshot } from "@ewatrade/storefront-runtime/server"
import type { PublicCatalogItem } from "../../../storefront-contracts/src/resources"
import { type GoldenFixtureName, goldenFixture } from "../golden-fixtures"
import { defaultComposition, getTemplateManifest } from "../registry"
import { storeFacts, storeSizeBand } from "./store-facts"

function snapshot(
  name: GoldenFixtureName,
  catalog: Partial<StorefrontClientSnapshot["resources"]["catalog"]> = {},
): StorefrontClientSnapshot {
  const fixture = goldenFixture(name)
  const manifest = getTemplateManifest(
    { template: { key: "catalog-v4", version: "2.0.0" } },
    "render",
  )
  return {
    mode: "live",
    locale: "en-NG",
    currencyCode: "NGN",
    composition: defaultComposition(manifest),
    resources: {
      ...fixture.resources,
      catalog: { ...fixture.resources.catalog, ...catalog },
    },
    capabilities: fixture.capabilities,
  }
}

/** A store of `count` products, half of them photographed when asked. */
function sized(count: number, photos = false) {
  const base = goldenFixture("no-photos").resources.catalog.items[0]
  if (!base) throw new Error("Missing fixture item.")
  const items: PublicCatalogItem[] = Array.from({ length: count }, (_, i) => ({
    ...base,
    id: `item-${i + 1}`,
    name: `Item ${i + 1}`,
    ...(photos && i % 2 === 0 ? { photoUrl: "/photo.svg" } : {}),
  }))
  return snapshot("no-photos", {
    items,
    offeringCounts: { products: count, services: 0 },
  })
}

test("size bands break at 0, 1–6, 7–19 and 20+", () => {
  expect(
    [0, 1, 6, 7, 19, 20, 400].map((count) => storeSizeBand(count)),
  ).toEqual(["empty", "tiny", "tiny", "small", "small", "full", "full"])
  expect(
    [0, 1, 6, 7, 19, 20].map((count) => storeFacts(sized(count)).band),
  ).toEqual(["empty", "tiny", "tiny", "small", "small", "full"])
})

test("host counts decide the band, not the loaded page", () => {
  const facts = storeFacts(snapshot("large-catalog"))
  expect(facts.total).toBe(50)
  expect(facts.band).toBe("full")
  expect(facts.completeListing).toBe(false)
  // No host counts and a partial page: the store's size is unknown.
  const partial = storeFacts(
    snapshot("large-catalog", { offeringCounts: undefined }),
  )
  expect(partial.known).toBe(false)
  expect(partial.band).toBeNull()
  // About loads no catalog: unknown, never "empty".
  const about = storeFacts(
    snapshot("mixed-catalog", { items: [], offeringCounts: undefined }),
  )
  expect(about.band).toBeNull()
  expect(about.offer).toBe("empty")
  // A complete page without host counts is its own count.
  expect(
    storeFacts(snapshot("single-item", { offeringCounts: undefined })).band,
  ).toBe("tiny")
})

test("a services-only store is flagged and never all sold out", () => {
  const facts = storeFacts(snapshot("services-only"))
  expect(facts.servicesOnly).toBe(true)
  expect(facts.offer).toBe("services")
  expect(facts.band).toBe("tiny")
  expect(facts.channels.serviceRequests).toBe(true)
  expect(facts.channels.orders).toBe(false)
  expect(facts.allSoldOut).toBe(false)
  expect(storeFacts(snapshot("mixed-catalog")).servicesOnly).toBe(false)
})

test("hidden items are reported so no total is claimed", () => {
  const facts = storeFacts(snapshot("free-plan-limit"))
  expect(facts.hasHiddenItems).toBe(true)
  expect(facts.band).toBe("tiny")
  // Hidden items may still be in stock.
  const sold = storeFacts(
    snapshot("free-plan-limit", {
      items: goldenFixture("free-plan-limit").resources.catalog.items.map(
        (item) => ({ ...item, availability: "OUT_OF_STOCK" as const }),
      ),
    }),
  )
  expect(sold.allSoldOut).toBe(false)
})

test("photo coverage is the share of loaded items with a photo", () => {
  expect(storeFacts(sized(4)).photoCoverage).toBe(0)
  expect(storeFacts(sized(4, true)).photoCoverage).toBe(0.5)
  expect(storeFacts(sized(3, true)).photoCoverage).toBeCloseTo(2 / 3)
  expect(storeFacts(snapshot("empty-catalog")).photoCoverage).toBe(0)
})

test("price range, sold out, channels and profile come from the snapshot", () => {
  const facts = storeFacts(snapshot("stock-and-variants"))
  expect(facts.priceRange).toEqual({
    min: 0,
    max: 1_500_000,
    currencyCode: "NGN",
  })
  expect(facts.allSoldOut).toBe(false)
  expect(facts.fulfilment.label).toBe("Pickup & delivery")
  expect(facts.channels.whatsapp).toBe(true)
  expect(facts.channels.orders).toBe(true)
  expect(facts.profile).toEqual({ logo: false, about: true })
  const items = goldenFixture("single-item").resources.catalog.items.map(
    (item) => ({ ...item, availability: "OUT_OF_STOCK" as const }),
  )
  expect(storeFacts(snapshot("single-item", { items })).allSoldOut).toBe(true)
  // A filtered page is no evidence that everything is sold out.
  expect(
    storeFacts(
      snapshot("single-item", {
        items,
        query: { availability: "out_of_stock" },
      }),
    ).allSoldOut,
  ).toBe(false)
  const empty = storeFacts(snapshot("empty-catalog"))
  expect(empty.band).toBe("empty")
  expect(empty.priceRange).toBeNull()
  expect(empty.allSoldOut).toBe(false)
})
