import { expect, test } from "bun:test"
import {
  LISTING_AVAILABILITY,
  LISTING_SORTS,
  catalogListingCustomized,
  catalogListingFiltered,
  catalogListingHref,
  catalogListingPathHref,
  catalogListingQuery,
  catalogListingShowsControls,
  pruneListingFormData,
} from "./catalog-listing"
import { detailHistoryChange } from "./commerce"

test("listing hrefs keep category and controls, add the cursor last and drop empty values", () => {
  const query = {
    q: "  ankara tote ",
    availability: "available",
    sort: "price_asc",
  } as const
  expect(catalogListingHref()).toBe("/")
  expect(catalogListingHref("cat-a")).toBe("/?category=cat-a")
  expect(catalogListingHref(null, null, query)).toBe(
    "/?q=ankara+tote&availability=available&sort=price_asc",
  )
  expect(catalogListingHref("cat-a", "s:abc_-1", query)).toBe(
    "/?category=cat-a&q=ankara+tote&availability=available&sort=price_asc&after=s%3Aabc_-1",
  )
  expect(catalogListingHref("cat-a", "", { q: "   " })).toBe("/?category=cat-a")
})

test("subcategory scope deep-links inside its root and survives paging and search", () => {
  const catalog = { category: "clothing", subcategory: "shirts" }
  expect(catalogListingHref(catalog, "a:item-9", { sort: "name_asc" })).toBe(
    "/?category=clothing&subcategory=shirts&sort=name_asc&after=a%3Aitem-9",
  )
  expect(catalogListingPathHref("/shop", catalog)).toBe(
    "/shop?category=clothing&subcategory=shirts",
  )
  // Without its root category a subcategory is dropped, never sent alone.
  expect(catalogListingHref({ category: null, subcategory: "shirts" })).toBe(
    "/",
  )
  const data = new FormData()
  data.set("category", "clothing")
  data.set("subcategory", "shirts")
  data.set("q", "linen")
  data.set("after", "a:item-9")
  const pruned = new URLSearchParams()
  for (const [key, value] of pruneListingFormData(data))
    pruned.append(key, String(value))
  expect(`/?${pruned}`).toBe(catalogListingHref(catalog, null, { q: "linen" }))
  const orphan = new FormData()
  orphan.set("subcategory", "shirts")
  expect([...pruneListingFormData(orphan).keys()]).toEqual([])
})

test("listing query keeps only known values and caps search like the server", () => {
  expect(
    catalogListingQuery({
      q: `  ${"x".repeat(130)}  `,
      availability: "in_stock" as never,
      sort: "newest" as never,
    }),
  ).toEqual({ q: "x".repeat(120) })
  expect(catalogListingQuery(null)).toEqual({})
  expect(catalogListingFiltered({ sort: "name_asc" })).toBe(false)
  expect(catalogListingCustomized({ sort: "name_asc" })).toBe(true)
  expect(catalogListingFiltered({ q: " shirt " })).toBe(true)
  expect(catalogListingFiltered({ availability: "out_of_stock" })).toBe(true)
  expect(catalogListingCustomized({ q: "  " })).toBe(false)
})

test("labels stay truthful: available means not marked out of stock", () => {
  expect(LISTING_AVAILABILITY.map((entry) => entry.label)).toEqual([
    "Not out of stock",
    "Out of stock",
  ])
  expect(LISTING_SORTS.map((entry) => entry.label)).toEqual([
    "Name A–Z",
    "Name Z–A",
    "Price low–high",
    "Price high–low",
  ])
})

test("GET form data is pruned to the same params the href helper builds; item and after never survive", () => {
  const data = new FormData()
  data.set("category", "cat-b")
  data.set("q", "  hem  ")
  data.set("availability", "")
  data.set("sort", "name_desc")
  data.set("after", "s:stale")
  data.set("item", "p1")
  const pruned = pruneListingFormData(data)
  const params = new URLSearchParams()
  for (const [key, value] of pruned) params.append(key, String(value))
  expect(`/?${params}`).toBe(
    catalogListingHref("cat-b", null, { q: "hem", sort: "name_desc" }),
  )
  const blank = new FormData()
  blank.set("q", "")
  blank.set("availability", "")
  blank.set("sort", "")
  expect([...pruneListingFormData(blank).keys()]).toEqual([])
})

test("history sync only acts when the open detail differs from the URL item", () => {
  // Listing Back/Forward with no detail open must not move focus or the title.
  expect(detailHistoryChange(null, null)).toBe(false)
  expect(detailHistoryChange(null, "")).toBe(false)
  // Back from an opened detail closes it; Forward to an item reopens it.
  expect(detailHistoryChange("p1", null)).toBe(true)
  expect(detailHistoryChange(null, "p1")).toBe(true)
  expect(detailHistoryChange("p1", "p1")).toBe(false)
  expect(detailHistoryChange("p1", "p2")).toBe(true)
})

test("listing controls wait for a template's own minimum", () => {
  const catalog = {
    items: Array.from({ length: 12 }, () => ({ kind: "PRODUCT" as const })),
    nextCursor: null,
    offeringCounts: { products: 12, services: 0 },
  }
  expect(catalogListingShowsControls(catalog, false)).toBe(true)
  expect(catalogListingShowsControls(catalog, false, 20)).toBe(false)
  // An applied search always keeps its controls so it can be cleared.
  expect(catalogListingShowsControls(catalog, true, 20)).toBe(true)
})
