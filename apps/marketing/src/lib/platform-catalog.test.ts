import { expect, test } from "bun:test"
import {
  isLocalPlatformCatalogPreview,
  platformAvailability,
  platformCatalogHref,
  platformCatalogState,
  platformItemPrice,
  platformOrigin,
  platformPreviewImage,
  platformWhatsAppUrl,
} from "./platform-catalog"

test("prices read like the storefront: From for ranges, ask when unpriced", () => {
  expect(
    platformItemPrice({
      priceMinor: 350000,
      isFromPrice: true,
      currencyCode: "NGN",
    }),
  ).toBe("From ₦3,500")
  expect(
    platformItemPrice({
      priceMinor: null,
      isFromPrice: false,
      currencyCode: "NGN",
    }),
  ).toBe("Ask for price")
  expect(platformAvailability("OUT_OF_STOCK")).toEqual({
    kind: "out",
    label: "Sold out",
  })
})

test("catalog links carry only listing state", () => {
  expect(platformCatalogHref("hypnos", {})).toBe("/b/hypnos")
  expect(
    platformCatalogHref("hypnos", {
      q: "  oud ",
      category: "cat_1",
      after: null,
    }),
  ).toBe("/b/hypnos?q=oud&category=cat_1")
})

test("platform origin comes from configuration, defaulting to ewatrade.com", () => {
  expect(platformOrigin({})).toBe("https://ewatrade.com")
  expect(
    platformOrigin({ MARKETING_URL: "https://ewatrade.localhost/x" }),
  ).toBe("https://ewatrade.localhost")
})

test("WhatsApp drafts need a public E.164 number and carry the order and page link", () => {
  const base = {
    intent: "order" as const,
    businessName: "Alhaq Tech",
    pageUrl: "https://ewatrade.com/b/alhaq/p/case",
    item: { name: "Clear case", option: "Galaxy A15", quantity: 2 },
  }
  expect(platformWhatsAppUrl({ ...base, phone: null })).toBeNull()
  expect(platformWhatsAppUrl({ ...base, phone: "08030000000" })).toBeNull()
  const url = new URL(
    platformWhatsAppUrl({ ...base, phone: "+2348030000000" }) ?? "",
  )
  expect(url.host).toBe("wa.me")
  expect(url.pathname).toBe("/2348030000000")
  expect(url.searchParams.get("text")).toBe(
    "Hello Alhaq Tech, I’d like to order:\n2 × Clear case (Galaxy A15)\nhttps://ewatrade.com/b/alhaq/p/case",
  )
})

test("QA preview is local-only: every env marker local and a local host", () => {
  const local = {
    NODE_ENV: "development",
    APP_ENV: "local",
    DEV_PROFILE: "local",
    EWATRADE_ENV_MODE: "local",
  }
  expect(isLocalPlatformCatalogPreview("ewatrade.localhost", local)).toBe(true)
  expect(isLocalPlatformCatalogPreview(null, local)).toBe(false)
  expect(
    isLocalPlatformCatalogPreview("ewatrade.localhost", {
      ...local,
      APP_ENV: "preview",
    }),
  ).toBe(false)
  expect(isLocalPlatformCatalogPreview("localhost:3097", local)).toBe(true)
  expect(isLocalPlatformCatalogPreview("ewatrade.com", local)).toBe(false)
  expect(
    isLocalPlatformCatalogPreview("ewatrade.localhost", {
      ...local,
      NODE_ENV: "production",
    }),
  ).toBe(false)
})

test("link previews use only the approved public photo path on the platform origin", () => {
  const origin = "https://ewatrade.com"
  expect(platformPreviewImage({ name: "Loafers" }, origin)).toBeUndefined()
  expect(
    platformPreviewImage(
      { name: "Loafers", photoUrl: "/api/catalog/public/stores/s1/photos/a1" },
      origin,
    ),
  ).toEqual({
    url: "https://ewatrade.com/api/catalog/public/stores/s1/photos/a1",
    alt: "Loafers",
  })
  // Gallery photo wins; anything outside the public route is refused.
  expect(
    platformPreviewImage(
      {
        name: "Loafers",
        photoUrl: "/api/catalog/public/stores/s1/photos/a1",
        photos: [
          { id: "a2", url: "/api/catalog/public/stores/s1/photos/a2", alt: "" },
        ],
      },
      origin,
    )?.url,
  ).toBe("https://ewatrade.com/api/catalog/public/stores/s1/photos/a2")
  expect(
    platformPreviewImage(
      { name: "x", photoUrl: "https://private.blob/x.jpg" },
      origin,
    ),
  ).toBeUndefined()
})

test("WhatsApp questions keep Unicode, punctuation and query strings intact", () => {
  const pageUrl = "https://ewatrade.com/b/jawdah/p/loafers?ref=a&b=c"
  const url = new URL(
    platformWhatsAppUrl({
      phone: "+2348030000000",
      intent: "ask",
      businessName: "Ẹwà & Sons #1",
      pageUrl,
      item: { name: "Àdìrẹ   “wrap”?", option: "Black / 42" },
    }) ?? "",
  )
  expect(url.searchParams.get("text")).toBe(
    `Hello Ẹwà & Sons #1, I have a question about Àdìrẹ “wrap”? (Black / 42).\n${pageUrl}`,
  )
  // A business-level draft carries the business page only.
  expect(
    new URL(
      platformWhatsAppUrl({
        phone: "+2348030000000",
        intent: "business",
        businessName: "Jawdah",
        pageUrl: "https://ewatrade.com/b/jawdah",
      }) ?? "",
    ).searchParams.get("text"),
  ).toBe(
    "Hello Jawdah, I found you on ẸwáTrade.\nhttps://ewatrade.com/b/jawdah",
  )
})

test("a sold-out product asks whether it is back, with the option and link", () => {
  const url = new URL(
    platformWhatsAppUrl({
      phone: "+2348030000000",
      intent: "restock",
      businessName: "Jawdah Shoes",
      pageUrl: "https://ewatrade.com/b/jawdah/p/loafers",
      item: { name: "Leather Loafers", option: "Black / 42", quantity: 3 },
    }) ?? "",
  )
  expect(url.searchParams.get("text")).toBe(
    "Hello Jawdah Shoes, is Leather Loafers (Black / 42) back in stock?\nhttps://ewatrade.com/b/jawdah/p/loafers",
  )
})

test("hide sold out and sort travel as plain GET params; featured is the default", () => {
  expect(
    platformCatalogHref("hypnos", {
      q: "oud",
      category: "cat_1",
      availability: "available",
      sort: "price_asc",
    }),
  ).toBe("/b/hypnos?q=oud&category=cat_1&availability=available&sort=price_asc")
  expect(platformCatalogHref("hypnos", { sort: "featured" })).toBe("/b/hypnos")
})

test("listing state from the URL keeps only accepted values", () => {
  expect(
    platformCatalogState({
      q: "x".repeat(200),
      availability: "available",
      sort: "price_desc",
      category: ["a", "b"],
    }),
  ).toEqual({
    q: "x".repeat(120),
    category: undefined,
    availability: "available",
    sort: "price_desc",
    after: undefined,
  })
  const loose = platformCatalogState({
    availability: "out_of_stock",
    sort: "featured",
  })
  expect(loose.availability).toBeUndefined()
  expect(loose.sort).toBeUndefined()
  expect(platformCatalogState({ sort: "drop table" }).sort).toBeUndefined()
})
