import type {
  PublicCatalogItem,
  StorefrontResources,
} from "@ewatrade/storefront-contracts/resources"
import { minorToMajorInput } from "@ewatrade/utils/currency"
import { storefrontUrl } from "./links"
import { storefrontPageUrl } from "./seo"

/**
 * schema.org JSON-LD for a live storefront page. Pure: it only reads the public
 * resources the page itself renders (no ids beyond public URLs, no emails, no
 * quantities), so callers decide *whether* to emit it (live, published, not a
 * Studio preview) and this decides *what*.
 */
export type StorefrontStructuredDataInput = {
  resources: Pick<StorefrontResources, "business" | "catalog" | "contact">
  platformDomain: string
  /** Template page key: "home", "about", "shop", "services" or another declared page. */
  pageKey: string
  /** Listing cursor; only shapes the canonical page URL. */
  after?: string
}

type Node = Record<string, unknown>

const SCHEMA = "https://schema.org/"

/** Minor units → major units, the same 2-decimal basis the page prices use. Zero stays 0. */
export function structuredDataPrice(priceMinor: number) {
  return Number(minorToMajorInput(priceMinor))
}

/**
 * Only facts the page states: `unknown` or absent stock is never claimed as
 * in stock, so availability is simply left out.
 */
export function structuredDataAvailability(
  item: Pick<PublicCatalogItem, "storefrontPolicy">,
  option: PublicCatalogItem["options"][number],
) {
  if (item.storefrontPolicy?.unavailable) return `${SCHEMA}OutOfStock`
  if (option.availability === "OUT_OF_STOCK" || option.stock === "out_of_stock")
    return `${SCHEMA}OutOfStock`
  if (option.availability === "MADE_TO_ORDER") return `${SCHEMA}MadeToOrder`
  if (option.stock === "low_stock") return `${SCHEMA}LimitedAvailability`
  if (option.stock === "in_stock") return `${SCHEMA}InStock`
  return null
}

function absoluteImage(url: string | undefined, home: string) {
  if (!url) return null
  try {
    const resolved = new URL(url, home)
    return resolved.protocol === "https:" || resolved.protocol === "http:"
      ? resolved.toString()
      : null
  } catch {
    return null
  }
}

function itemImages(item: PublicCatalogItem, home: string) {
  const urls = [
    item.photoUrl,
    ...(item.photos ?? []).map((photo) => photo.url),
    ...item.options.map((option) => option.photoUrl),
  ]
    .map((url) => absoluteImage(url, home))
    .filter((url): url is string => Boolean(url))
  return [...new Set(urls)]
}

function categoryTrail(
  categoryId: string | null | undefined,
  subcategoryId: string | null | undefined,
  categories: StorefrontResources["catalog"]["categories"],
) {
  if (!categoryId) return []
  for (const root of categories) {
    if (root.id === categoryId) {
      const sub = subcategoryId
        ? root.subcategories?.find((entry) => entry.id === subcategoryId)
        : undefined
      return sub
        ? [
            { id: root.id, name: root.name },
            { id: sub.id, name: sub.name, parent: root.id },
          ]
        : [{ id: root.id, name: root.name }]
    }
    const sub = root.subcategories?.find((entry) => entry.id === categoryId)
    if (sub)
      return [
        { id: root.id, name: root.name },
        { id: sub.id, name: sub.name, parent: root.id },
      ]
  }
  return []
}

const PAGE_LABELS: Record<string, string> = {
  about: "About",
  shop: "Shop",
  services: "Services",
}

export function storefrontJsonLd(input: StorefrontStructuredDataInput): Node {
  const { business, catalog, contact } = input.resources
  const slug = business.slug
  const domain = input.platformDomain
  const home = storefrontUrl(slug, domain)
  const businessId = `${home}#business`
  const itemUrl = (item: PublicCatalogItem) =>
    storefrontUrl(slug, domain, item.id)
  const categoryUrl = (entry: { id: string; parent?: string }) =>
    storefrontPageUrl({ slug }, domain, {
      category: entry.parent ?? entry.id,
      subcategory: entry.parent ? entry.id : null,
    })

  const phone = contact.whatsAppPhone?.trim()
  const logoUrl = business.logo ? absoluteImage(business.logo.src, home) : null
  const organization: Node = {
    "@type": "Organization",
    "@id": businessId,
    name: business.name,
    url: home,
    ...(business.description ? { description: business.description } : {}),
    ...(logoUrl ? { logo: logoUrl } : {}),
    ...(phone && /^\+?[\d\s()-]{7,20}$/.test(phone)
      ? {
          contactPoint: {
            "@type": "ContactPoint",
            telephone: phone,
            contactType: "customer service",
          },
        }
      : {}),
  }
  const website: Node = {
    "@type": "WebSite",
    "@id": `${home}#website`,
    url: home,
    name: business.name,
    publisher: { "@id": businessId },
  }

  const entity = (item: PublicCatalogItem): Node => {
    const url = itemUrl(item)
    const images = itemImages(item, home)
    // Items without options carry their price and availability on the item itself.
    const options: PublicCatalogItem["options"] = item.options.length
      ? item.options
      : [
          {
            id: item.id,
            name: item.name,
            priceMinor: item.priceMinor,
            currencyCode: item.currencyCode,
            availability: item.availability,
          },
        ]
    const priced = options.filter((option) => option.priceMinor !== null)
    const isService = item.kind === "SERVICE"
    const offers = priced.map((option) => {
      const availability = isService
        ? null
        : structuredDataAvailability(item, option)
      return {
        "@type": "Offer",
        ...(item.options.length > 1 ? { name: option.name } : {}),
        url,
        price: structuredDataPrice(option.priceMinor ?? 0),
        priceCurrency: option.currencyCode,
        ...(availability ? { availability } : {}),
        seller: { "@id": businessId },
      }
    })
    return {
      "@type": isService ? "Service" : "Product",
      "@id": `${url}#item`,
      name: item.name,
      url,
      ...(item.description ? { description: item.description } : {}),
      ...(images.length ? { image: images } : {}),
      ...(item.category ? { category: item.category.name } : {}),
      ...(isService
        ? { provider: { "@id": businessId } }
        : { brand: { "@id": businessId } }),
      ...(offers.length
        ? { offers: offers.length === 1 ? offers[0] : offers }
        : {}),
    }
  }

  const crumbs: { name: string; url: string }[] = [
    { name: business.name, url: home },
  ]
  const highlighted =
    input.pageKey === "about" ? null : (catalog.highlightedItem ?? null)
  let pageType = "CollectionPage"
  let pageUrl: string
  let pageName = business.name
  let mainEntity: Node

  if (highlighted) {
    pageType = "ItemPage"
    pageUrl = itemUrl(highlighted)
    pageName = highlighted.name
    for (const entry of categoryTrail(
      highlighted.category?.id,
      null,
      catalog.categories,
    ))
      crumbs.push({ name: entry.name, url: categoryUrl(entry) })
    crumbs.push({ name: highlighted.name, url: pageUrl })
    mainEntity = entity(highlighted)
  } else if (input.pageKey === "about") {
    pageType = "AboutPage"
    pageUrl = storefrontPageUrl({ slug }, domain, { page: "about" })
    pageName = `About ${business.name}`
    crumbs.push({ name: "About", url: pageUrl })
    mainEntity = { "@id": businessId }
  } else {
    const trail = categoryTrail(
      catalog.category,
      catalog.subcategory,
      catalog.categories,
    )
    const listing = new URL(
      storefrontPageUrl({ slug }, domain, {
        category: catalog.category,
        subcategory: catalog.subcategory,
        after: input.after,
        ...catalog.query,
      }),
    )
    if (input.pageKey !== "home") {
      listing.pathname = `/${encodeURIComponent(input.pageKey)}`
      const label = PAGE_LABELS[input.pageKey] ?? input.pageKey
      crumbs.push({
        name: label,
        url: new URL(listing.pathname, home).toString(),
      })
      pageName = `${label} | ${business.name}`
    }
    for (const entry of trail)
      crumbs.push({ name: entry.name, url: categoryUrl(entry) })
    if (trail.length) pageName = `${trail.at(-1)?.name} | ${business.name}`
    pageUrl = listing.toString()
    mainEntity = {
      "@type": "ItemList",
      numberOfItems: catalog.items.length,
      itemListElement: catalog.items.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        url: itemUrl(item),
        name: item.name,
      })),
    }
  }

  const graph: Node[] = [organization, website]
  const page: Node = {
    "@type": pageType,
    "@id": `${pageUrl}#page`,
    url: pageUrl,
    name: pageName,
    isPartOf: { "@id": website["@id"] },
    about: { "@id": businessId },
    mainEntity,
  }
  if (crumbs.length > 1) {
    const breadcrumb: Node = {
      "@type": "BreadcrumbList",
      "@id": `${pageUrl}#breadcrumb`,
      itemListElement: crumbs.map((crumb, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: crumb.name,
        item: crumb.url,
      })),
    }
    page.breadcrumb = { "@id": breadcrumb["@id"] }
    graph.push(page, breadcrumb)
  } else graph.push(page)
  return { "@context": "https://schema.org", "@graph": graph }
}

/**
 * Merchant text can never end the script element or open a comment/CDATA: every
 * `<`, `>` and `&` (plus the JS line separators) is a JSON unicode escape, so
 * `JSON.parse` returns the original text unchanged.
 */
export function serializeJsonLd(value: unknown) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029")
}
