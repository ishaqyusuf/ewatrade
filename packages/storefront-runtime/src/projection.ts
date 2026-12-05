import type {
  CatalogQuery,
  PublicCatalogItem,
  StorefrontBusinessLogo,
  StorefrontCapabilities,
  StorefrontCategory,
  StorefrontCommerceResource,
  StorefrontResources,
} from "../../storefront-contracts/src/resources"
import { storefrontDesignResources } from "./design-assets"

/** The existing public projection only; never pass a database row to a template. */
export type PublicStorefrontProjection = {
  name: string
  slug: string
  description: string | null
  timezone?: string
  /** Live business logo; null shows initials. */
  logo?: StorefrontBusinessLogo | null
  currencyCode: string
  items: PublicCatalogItem[]
  highlightedItem: PublicCatalogItem | null
  categories: StorefrontCategory[]
  category: string | null
  subcategory?: string | null
  nextCursor: string | null
  hasHiddenItems: boolean
  query?: Pick<CatalogQuery, "q" | "availability" | "sort">
  chatToken: string | null
  whatsAppPhone: string | null
  serviceRequestEntry?: { formId: string; offeringIds: readonly string[] }
  offeringCounts?: { products: number; services: number }
  /** Pinned public items beyond this page; never a second listing. */
  pinnedItems?: PublicCatalogItem[]
  /** Prepared by the host from server facts; presentation only. */
  commerce?: StorefrontCommerceResource
}

/**
 * Low-stock counts survive only for a composition that opted in
 * (`publicLowStockCountsEnabled`); every other snapshot is serialized without them,
 * whatever the loader returned.
 */
function gateItem(
  item: PublicCatalogItem,
  lowStockCounts: boolean,
): PublicCatalogItem {
  if (lowStockCounts || !item.options.some((option) => option.lowStockQuantity))
    return item
  return {
    ...item,
    options: item.options.map(({ lowStockQuantity: _, ...option }) => option),
  }
}

/** Explicit projection keeps extra repository metadata out of client snapshots. */
export function publicStorefrontResources(
  input: PublicStorefrontProjection,
  options: { lowStockCounts?: boolean } = {},
): {
  resources: StorefrontResources
  capabilities: StorefrontCapabilities
} {
  const counts = options.lowStockCounts === true
  const store: PublicStorefrontProjection = {
    ...input,
    items: input.items.map((item) => gateItem(item, counts)),
    highlightedItem: input.highlightedItem
      ? gateItem(input.highlightedItem, counts)
      : null,
    ...(input.pinnedItems
      ? { pinnedItems: input.pinnedItems.map((item) => gateItem(item, counts)) }
      : {}),
  }
  const items = [
    ...store.items,
    ...(store.highlightedItem ? [store.highlightedItem] : []),
  ]
  return {
    resources: {
      business: {
        name: store.name,
        slug: store.slug,
        description: store.description,
        timezone: store.timezone ?? "Africa/Lagos",
        ...(store.logo ? { logo: store.logo } : {}),
      },
      catalog: {
        items: store.items,
        highlightedItem: store.highlightedItem,
        categories: store.categories,
        category: store.category,
        ...(store.subcategory ? { subcategory: store.subcategory } : {}),
        nextCursor: store.nextCursor,
        hasHiddenItems: store.hasHiddenItems,
        ...(store.query ? { query: store.query } : {}),
        ...(store.offeringCounts
          ? { offeringCounts: store.offeringCounts }
          : {}),
        ...(store.pinnedItems?.length
          ? { pinnedItems: store.pinnedItems }
          : {}),
      },
      contact: {
        chatToken: store.chatToken,
        whatsAppPhone: store.whatsAppPhone,
        ...(store.serviceRequestEntry
          ? { serviceRequestEntry: store.serviceRequestEntry }
          : {}),
      },
      assets: storefrontDesignResources(),
      ...(store.commerce ? { commerce: store.commerce } : {}),
    },
    capabilities: {
      catalog: { available: true },
      services: { available: items.some((item) => item.kind === "SERVICE") },
      conversation: { available: !!store.chatToken },
      whatsappEnquiry: { available: !!store.whatsAppPhone },
      serviceRequest: { available: !!store.serviceRequestEntry },
    },
  }
}
