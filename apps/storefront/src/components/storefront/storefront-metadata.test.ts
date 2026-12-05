import { expect, test } from "bun:test"
import {
  productWhatsAppUrl,
  storefrontUrl,
} from "@ewatrade/storefront-runtime/links"
import {
  storefrontIcons,
  storefrontManifest,
  storefrontMetadata,
} from "./storefront-metadata"
import type { PublicStorefront } from "./storefront-types"

const store: PublicStorefront = {
  name: "Everyday Store",
  slug: "everyday",
  description: "Thoughtful essentials.",
  currencyCode: "NGN",
  isQaPreview: true,
  planId: "starter",
  storefrontItems: 3,
  customerMessages: false,
  chatToken: null,
  whatsAppPhone: null,
  category: null,
  categories: [],
  nextCursor: null,
  highlightedItem: null,
  hasHiddenItems: false,
  items: [],
}

test("shop and eligible item links have distinct absolute OG images and canonical URLs", () => {
  const home = storefrontMetadata(store, "localhost")
  expect(home.openGraph).toMatchObject({
    url: "https://everyday.ewatrade-storefront.localhost/",
    images: [
      {
        width: 1200,
        height: 630,
        url: "https://everyday.ewatrade-storefront.localhost/share-image",
      },
    ],
  })
  expect(home.robots).toEqual({ index: false, follow: false })
  const detail = storefrontMetadata(
    {
      ...store,
      highlightedItem: {
        id: "item-1",
        name: "Sandals",
        kind: "PRODUCT",
        description: "Soft leather.",
        category: null,
        illustrationId: "ill-sandal",
        priceMinor: 1850000,
        currencyCode: "NGN",
        isFromPrice: false,
        availability: null,
        options: [],
      },
    },
    "localhost",
  )
  expect(detail.title).toBe("Sandals | Everyday Store")
  expect(detail.description).toContain("18,500")
  expect(detail.openGraph).toMatchObject({
    url: "https://everyday.ewatrade-storefront.localhost/?item=item-1",
    images: [
      {
        url: "https://everyday.ewatrade-storefront.localhost/share-image?item=item-1",
      },
    ],
  })
  expect(detail.twitter).toMatchObject({ card: "summary_large_image" })
})

test("WhatsApp draft contains exact product link and text with reserved characters intact", () => {
  const link = storefrontUrl("everyday", "ewatrade.com", "item-1")
  const draft = productWhatsAppUrl("+2348031234567", "Bags & hats #1", link)
  expect(draft).not.toBeNull()
  if (!draft) throw new Error("Expected a WhatsApp draft")
  const url = new URL(draft)
  expect(url.origin).toBe("https://wa.me")
  expect(url.pathname).toBe("/2348031234567")
  expect(url.searchParams.get("text")).toBe(
    `Hello, I’d like to ask about Bags & hats #1.\n${link}`,
  )
  expect(productWhatsAppUrl(null, "Name", link)).toBeNull()
  expect(productWhatsAppUrl("https://evil.test", "Name", link)).toBeNull()
  expect(productWhatsAppUrl("08031234567", "Name", link)).toBeNull()
})

test("About and pagination have page-specific canonicals/social metadata; local and QA stay noindex", () => {
  const live = { ...store, isQaPreview: false }
  const about = storefrontMetadata(live, "ewatrade.com", { page: "about" })
  expect(about.title).toBe("About Everyday Store")
  expect(about.alternates).toEqual({
    canonical: "https://everyday.ewatrade.com/about",
  })
  expect(about.openGraph).toMatchObject({
    url: "https://everyday.ewatrade.com/about",
    description: store.description,
  })
  expect(about.robots).toEqual({ index: true, follow: true })
  const paged = storefrontMetadata(live, "ewatrade.com", {
    after: "a:item-2",
    category: "cat-1",
  })
  expect(paged.alternates).toEqual({
    canonical: "https://everyday.ewatrade.com/?category=cat-1&after=a%3Aitem-2",
  })
  expect(
    storefrontMetadata(live, "localhost", { indexable: false }).robots,
  ).toEqual({ index: false, follow: false })
})

test("filtered listing canonicals retain query state without indexing search permutations; item canonicals remain stable", () => {
  const live = { ...store, isQaPreview: false }
  const metadata = storefrontMetadata(live, "ewatrade.com", {
    q: "Rice & beans",
    availability: "available",
    sort: "price_asc",
  })
  expect(metadata.alternates?.canonical).toBe(
    "https://everyday.ewatrade.com/?q=Rice+%26+beans&availability=available&sort=price_asc",
  )
  expect(metadata.robots).toEqual({ index: false, follow: false })
})

test("tab icons use the live logo files, or an initials icon without one", () => {
  const initials = storefrontIcons({ name: "Everyday Store", logo: null })
  expect(initials.icon[0]?.url).toStartWith("data:image/svg+xml,")
  expect(decodeURIComponent(initials.icon[0]?.url ?? "")).toContain(
    ">ES</text>",
  )
  const icons = storefrontMetadata(
    {
      ...store,
      logo: {
        id: "bl0123456789abcdef",
        layout: "mark",
        width: 512,
        height: 512,
        src: "/api/brand/logos/bl0123456789abcdef/logo.png",
        markSrc: "/api/brand/logos/bl0123456789abcdef/mark-192.png",
        appleTouchIconSrc:
          "/api/brand/logos/bl0123456789abcdef/apple-touch-icon.png",
        faviconSrc: "/api/brand/logos/bl0123456789abcdef/favicon-32.png",
        faviconIcoSrc: "/api/brand/logos/bl0123456789abcdef/favicon.ico",
      },
    },
    "ewatrade.com",
  ).icons
  expect(icons).toEqual({
    icon: [
      {
        url: "/api/brand/logos/bl0123456789abcdef/favicon.ico",
        sizes: "48x48",
      },
      {
        url: "/api/brand/logos/bl0123456789abcdef/favicon-32.png",
        type: "image/png",
        sizes: "32x32",
      },
    ],
    apple: [
      {
        url: "/api/brand/logos/bl0123456789abcdef/apple-touch-icon.png",
        sizes: "180x180",
      },
    ],
  })
})

test("manifest uses the square logo files, or the initials icon without a logo", () => {
  const withLogo = storefrontManifest({
    ...store,
    logo: {
      id: "bl0123456789abcdef01234567",
      layout: "mark",
      width: 512,
      height: 512,
      src: "/api/brand/logos/bl0123456789abcdef01234567/logo.png",
      markSrc: "/api/brand/logos/bl0123456789abcdef01234567/mark-192.png",
      appleTouchIconSrc:
        "/api/brand/logos/bl0123456789abcdef01234567/apple-touch-icon.png",
      faviconSrc: "/api/brand/logos/bl0123456789abcdef01234567/favicon-32.png",
      faviconIcoSrc: "/api/brand/logos/bl0123456789abcdef01234567/favicon.ico",
    },
  })
  expect(withLogo.name).toBe("Everyday Store")
  expect(withLogo.start_url).toBe("/")
  expect(withLogo.icons?.map((icon) => icon.sizes)).toEqual([
    "192x192",
    "512x512",
    "180x180",
  ])
  expect(withLogo.icons?.[1]?.src).toBe(
    "/api/brand/logos/bl0123456789abcdef01234567/mark-512.png",
  )
  const initials = storefrontManifest({ ...store, logo: null })
  expect(initials.icons).toHaveLength(1)
  expect(initials.icons?.[0]?.type).toBe("image/svg+xml")
  expect(initials.short_name).toBe("ES")
})
