"use client"

import type { PublicCatalogItem } from "@ewatrade/storefront-contracts"
import { StorefrontCardRating } from "@ewatrade/storefront-runtime/features/reviews"
import {
  handleStorefrontItemClick,
  storefrontItemHref,
} from "@ewatrade/storefront-runtime/links"
import {
  StorefrontArtwork,
  availabilityLabel,
} from "@ewatrade/storefront-runtime/primitives"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@ewatrade/ui"
import { itemPriceLabel } from "./price"

/** Products on a services-first page: a compact shelf that opens the shared detail dialog. */
export function ProductShelf({
  ids,
  businessName,
  products,
  onOpen,
}: {
  ids: string
  businessName: string
  products: PublicCatalogItem[]
  onOpen: (id: string) => void
}) {
  return (
    <section className="sc-shelf" aria-labelledby={`${ids}-shelf`}>
      <h2 id={`${ids}-shelf`}>Also on {businessName}'s shelves</h2>
      <ul>
        {products.map((item) => (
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
                  <StorefrontArtwork item={item} slot="thumb" />
                </div>
              </ItemMedia>
              <ItemContent>
                <ItemTitle>{item.name}</ItemTitle>
                {item.description ? (
                  <ItemDescription>{item.description}</ItemDescription>
                ) : null}
              </ItemContent>
              <ItemActions className="sc-shelf-price">
                <span className="sc-price">{itemPriceLabel(item)}</span>
                <StorefrontCardRating item={item} />
                {availabilityLabel(item.availability) ? (
                  <span className="sc-availability">
                    {availabilityLabel(item.availability)}
                  </span>
                ) : null}
              </ItemActions>
            </Item>
          </li>
        ))}
      </ul>
    </section>
  )
}
