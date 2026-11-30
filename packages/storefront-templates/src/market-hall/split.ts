import type { PublicCatalogItem } from "../../../storefront-contracts/src/resources"

/** Products lead the floor; services move to the counter. A service-only page puts services on the floor. */
export function marketHallSplit(items: readonly PublicCatalogItem[]) {
  const products = items.filter((item) => item.kind === "PRODUCT")
  const services = items.filter((item) => item.kind === "SERVICE")
  return products.length
    ? { floor: products, counter: services }
    : { floor: services, counter: [] }
}

/** Deterministic plinth pick from the loaded page: in stock with a photo, then in stock, then first. */
export function marketHallFeature(items: readonly PublicCatalogItem[]) {
  return (
    items.find(
      (item) => item.photoUrl && item.availability !== "OUT_OF_STOCK",
    ) ??
    items.find((item) => item.availability !== "OUT_OF_STOCK") ??
    items[0] ??
    null
  )
}
