import type { PublicCatalogItem } from "@ewatrade/storefront-contracts"
import { formatStorefrontItemPrice } from "@ewatrade/storefront-runtime/primitives"
import { SERVICE_PRICE_ON_REQUEST } from "../shared/service-option-picker"

export const NO_BOOKING_LINE =
  "Requesting a quote does not book a time or take a payment."

/** Concierge-only price wording: an unlisted price reads "Price on request". */
export function itemPriceLabel(item: PublicCatalogItem) {
  return item.priceMinor === null
    ? SERVICE_PRICE_ON_REQUEST
    : formatStorefrontItemPrice(
        item.priceMinor,
        item.currencyCode,
        item.isFromPrice,
      )
}

/** Untouched services start with their first option that is not out of stock. */
export function defaultOptionIds(service: PublicCatalogItem) {
  const first = service.options.find(
    (option) => option.availability !== "OUT_OF_STOCK",
  )
  return first ? [first.id] : []
}
