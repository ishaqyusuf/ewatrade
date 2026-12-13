"use client"

import type { PublicCatalogItem } from "@ewatrade/storefront-contracts"
import { StorefrontCardRating } from "@ewatrade/storefront-runtime/features/reviews"
import {
  handleStorefrontItemClick,
  storefrontItemHref,
} from "@ewatrade/storefront-runtime/links"
import { availabilityLabel } from "@ewatrade/storefront-runtime/primitives"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemMedia,
  ItemTitle,
} from "@ewatrade/ui"
import { ShopfrontIcon } from "../canvas/shopfront-icons"
import { itemPriceLabel } from "./price"
import { ConciergeArtwork } from "./waveform"

/** Products on a services-first page: a compact shelf that opens the shared detail dialog. */
export function ProductShelf({
  ids,
  hasServices,
  products,
  onOpen,
}: {
  ids: string
  hasServices: boolean
  products: PublicCatalogItem[]
  onOpen: (id: string) => void
}) {
  return (
    <section className="sc-shelf" aria-labelledby={`${ids}-shelf`}>
      <h2 id={`${ids}-shelf`}>
        {hasServices ? "Also in the shop" : "Products"}
      </h2>
      <ul>
        {products.map((item, index) => (
          <li key={item.id}>
            <Item
              size="sm"
              render={
                // biome-ignore lint/a11y/useAnchorContent: Item renders its visible children into this anchor.
                <a href={storefrontItemHref(item.id)} />
              }
              onClick={(event) =>
                handleStorefrontItemClick(event, () => onOpen(item.id))
              }
            >
              <ItemMedia>
                <div className="sc-art">
                  <ConciergeArtwork item={item} index={index + 4} />
                </div>
              </ItemMedia>
              <ItemContent>
                <ItemTitle>{item.name}</ItemTitle>
                <div className="sc-shelf-price">
                  <span className="sc-price">{itemPriceLabel(item)}</span>
                  <StorefrontCardRating item={item} />
                  {availabilityLabel(item.availability) ? (
                    <span className="sc-availability">
                      {availabilityLabel(item.availability)}
                    </span>
                  ) : null}
                </div>
              </ItemContent>
              <ItemActions>
                <ShopfrontIcon name="arrow" />
              </ItemActions>
            </Item>
          </li>
        ))}
      </ul>
    </section>
  )
}
