import {
  itemSoldOut,
  storefrontMode,
} from "@ewatrade/storefront-runtime/commerce/model"
import { productWhatsAppUrl } from "@ewatrade/storefront-runtime/links"
import type { StorefrontClientSnapshot } from "@ewatrade/storefront-runtime/server"
import type { PublicCatalogItem } from "../../../storefront-contracts/src/resources"

/**
 * Store shape (Workshop store-shape 02): Empty 0, Tiny 1–6, Small 7–19, Full 20+.
 * A template reads the band to decide how much shop furniture a store needs.
 */
export type StoreSizeBand = "empty" | "tiny" | "small" | "full"

export const STORE_SIZE_TINY_MAX = 6
export const STORE_SIZE_SMALL_MAX = 19

export function storeSizeBand(total: number): StoreSizeBand {
  if (total <= 0) return "empty"
  if (total <= STORE_SIZE_TINY_MAX) return "tiny"
  if (total <= STORE_SIZE_SMALL_MAX) return "small"
  return "full"
}

export type StoreFacts = {
  products: number
  services: number
  total: number
  /**
   * The total is a real figure: the host's store-wide (plan-capped) counts, or a
   * complete unfiltered listing that loaded at least one item. Pages such as
   * About load no catalog, so their empty list is unknown, not empty.
   */
  known: boolean
  /** A plan cap hides part of the store: no total may be claimed. */
  hasHiddenItems: boolean
  /** Null while the total is unknown. */
  band: StoreSizeBand | null
  offer: "products" | "services" | "mixed" | "empty"
  servicesOnly: boolean
  /**
   * This page loaded the whole visible store with no category, search or
   * availability filter: item-level facts below describe the store, not a slice.
   */
  completeListing: boolean
  /** Root categories holding public items. */
  categoryCount: number
  /** Share (0–1) of loaded items with a photo; 0 when none are loaded. */
  photoCoverage: number
  /** Listed prices of loaded items; null when none has a price. */
  priceRange: { min: number; max: number; currencyCode: string } | null
  /** Every product of a complete listing is sold out (services never are). */
  allSoldOut: boolean
  fulfilment: {
    pickup: boolean
    delivery: boolean
    label: "Pickup & delivery" | "Pickup" | "Delivery" | null
  }
  channels: {
    /** Enquiries allowed and the public number is a valid wa.me target. */
    whatsapp: boolean
    chat: boolean
    /** Product order requests (bag → checkout). */
    orders: boolean
    /** Service request form for at least one listed service. */
    serviceRequests: boolean
  }
  profile: {
    logo: boolean
    /** The business wrote a description: About has something to say. */
    about: boolean
  }
  // Reviews, order-activity bands and opening hours are not in the snapshot
  // yet; templates must not show them until a loader provides real values.
}

function soldOut(item: PublicCatalogItem) {
  return item.availability === "OUT_OF_STOCK" || itemSoldOut(item)
}

/** One pure read of the client snapshot that every template can shape itself from. */
export function storeFacts(snapshot: StorefrontClientSnapshot): StoreFacts {
  const { catalog, commerce, contact, business } = snapshot.resources
  const { capabilities } = snapshot
  const { items } = catalog
  const counted = storefrontMode({
    offeringCounts: catalog.offeringCounts,
    items,
  })
  const completeListing =
    !catalog.nextCursor &&
    !catalog.category &&
    !catalog.query?.q &&
    !catalog.query?.availability
  // Without host counts a filtered or partial page says nothing about the store.
  const known =
    catalog.offeringCounts !== undefined ||
    (completeListing && items.length > 0)
  const products = known ? counted.products : 0
  const services = known ? counted.services : 0
  const total = products + services
  const offer =
    products && services
      ? "mixed"
      : products
        ? "products"
        : services
          ? "services"
          : "empty"
  const withPhoto = items.filter((item) => item.photoUrl).length
  const prices = items.flatMap((item) =>
    item.priceMinor === null ? [] : [item.priceMinor],
  )
  const productItems = items.filter((item) => item.kind === "PRODUCT")
  const pickup = commerce?.fulfilment.includes("pickup") ?? false
  const delivery = commerce?.fulfilment.includes("delivery") ?? false
  return {
    products,
    services,
    total,
    known,
    hasHiddenItems: catalog.hasHiddenItems,
    band: known ? storeSizeBand(total) : null,
    offer,
    servicesOnly: offer === "services",
    completeListing,
    categoryCount: catalog.categories.length,
    photoCoverage: items.length ? withPhoto / items.length : 0,
    priceRange: prices.length
      ? {
          min: Math.min(...prices),
          max: Math.max(...prices),
          currencyCode: items[0]?.currencyCode ?? snapshot.currencyCode,
        }
      : null,
    allSoldOut:
      completeListing &&
      !catalog.hasHiddenItems &&
      productItems.length > 0 &&
      productItems.length === items.length &&
      productItems.every(soldOut),
    fulfilment: {
      pickup,
      delivery,
      label:
        pickup && delivery
          ? "Pickup & delivery"
          : pickup
            ? "Pickup"
            : delivery
              ? "Delivery"
              : null,
    },
    channels: {
      whatsapp:
        capabilities.whatsappEnquiry.available &&
        !!productWhatsAppUrl(contact.whatsAppPhone, "store", "https://store/"),
      chat: capabilities.conversation.available,
      orders: products > 0 && !!commerce?.orderRequests.available,
      serviceRequests:
        services > 0 &&
        capabilities.serviceRequest.available &&
        !!contact.serviceRequestEntry,
    },
    profile: {
      logo: !!business.logo,
      about: !!business.description?.trim(),
    },
  }
}
