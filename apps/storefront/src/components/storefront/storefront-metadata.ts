import type { CatalogQuery } from "@ewatrade/storefront-contracts/resources"
import { storefrontUrl } from "@ewatrade/storefront-runtime/links"
import {
  formatStorefrontPrice,
  storefrontInitials,
} from "@ewatrade/storefront-runtime/presentation"
import { storefrontPageUrl } from "@ewatrade/storefront-runtime/seo"
import { businessLogoAssetPath } from "@ewatrade/utils/business-logo"
import type { Metadata, MetadataRoute } from "next"
import type { PublicStorefront, PublicStorefrontItem } from "./storefront-types"

export function storefrontShareDescription(
  store: PublicStorefront,
  item?: PublicStorefrontItem | null,
) {
  const price =
    item?.priceMinor != null
      ? `${item.isFromPrice ? "From " : ""}${formatStorefrontPrice(item.priceMinor, item.currencyCode)}`
      : null
  return (
    [price, item ? item.description : store.description]
      .filter(Boolean)
      .join(" · ")
      .slice(0, 240) ||
    (item
      ? `Discover ${item.name} at ${store.name}.`
      : `Browse products and services from ${store.name}.`)
  )
}

/** Initials tile as an SVG favicon, used until the business adds a logo. */
export function storefrontInitialsIcon(name: string) {
  const initials = storefrontInitials(name)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#151b28"/><text x="32" y="33" dominant-baseline="central" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="${initials.length > 1 ? 26 : 32}" font-weight="700" fill="#ffffff">${initials.replace(/[<>&"']/g, "")}</text></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

/** Tab, bookmark and home-screen icons: the business logo, or its initials. */
export function storefrontIcons(
  store: Pick<PublicStorefront, "name" | "logo">,
) {
  const logo = store.logo
  if (!logo)
    return {
      icon: [
        { url: storefrontInitialsIcon(store.name), type: "image/svg+xml" },
      ],
    } satisfies Metadata["icons"]
  return {
    icon: [
      { url: logo.faviconIcoSrc, sizes: "48x48" },
      { url: logo.faviconSrc, type: "image/png", sizes: "32x32" },
    ],
    apple: [{ url: logo.appleTouchIconSrc, sizes: "180x180" }],
  } satisfies Metadata["icons"]
}

/**
 * Web app manifest for "Add to home screen": the business name and its
 * square logo files (192/512), or the initials icon until a logo is added.
 */
export function storefrontManifest(
  store: Pick<PublicStorefront, "name" | "description" | "logo">,
): MetadataRoute.Manifest {
  const logo = store.logo
  return {
    name: store.name,
    short_name:
      store.name.length > 12 ? storefrontInitials(store.name) : store.name,
    ...(store.description ? { description: store.description } : {}),
    start_url: "/",
    scope: "/",
    display: "browser",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: logo
      ? [
          {
            src: businessLogoAssetPath(logo.id, "mark-192.png"),
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: businessLogoAssetPath(logo.id, "mark-512.png"),
            sizes: "512x512",
            type: "image/png",
          },
          {
            src: logo.appleTouchIconSrc,
            sizes: "180x180",
            type: "image/png",
          },
        ]
      : [
          {
            src: storefrontInitialsIcon(store.name),
            sizes: "any",
            type: "image/svg+xml",
          },
        ],
  }
}

export function storefrontMetadata(
  store: PublicStorefront,
  platformDomain: string,
  query: {
    page?: "home" | "about"
    after?: string
    category?: string | null
    subcategory?: string | null
    indexable?: boolean
    q?: string
    availability?: CatalogQuery["availability"]
    sort?: CatalogQuery["sort"]
  } = {},
): Metadata {
  const item = query.page === "about" ? null : store.highlightedItem
  const url = storefrontPageUrl(store, platformDomain, {
    ...query,
    item: item?.id,
  })
  const image = new URL(
    "/share-image",
    storefrontUrl(store.slug, platformDomain),
  )
  if (item) image.searchParams.set("item", item.id)
  const title =
    query.page === "about"
      ? `About ${store.name}`
      : item
        ? `${item.name} | ${store.name}`
        : `${store.name} | ẸwáTrade`
  const description = storefrontShareDescription(store, item)
  const images = [
    {
      url: image.toString(),
      width: 1200,
      height: 630,
      alt: item ? `${item.name} — ${store.name}` : store.name,
      type: "image/png",
    },
  ]
  return {
    title,
    description,
    icons: storefrontIcons(store),
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      siteName: store.name,
      title,
      description,
      url,
      images,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: images.map((image) => image.url),
    },
    robots:
      store.isQaPreview ||
      query.indexable === false ||
      (!item && !!(query.q?.trim() || query.availability || query.sort))
        ? { index: false, follow: false }
        : { index: true, follow: true },
  }
}
