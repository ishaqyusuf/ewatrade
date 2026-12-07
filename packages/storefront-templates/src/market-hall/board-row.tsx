"use client"

import {
  handleStorefrontItemClick,
  storefrontItemHref,
} from "@ewatrade/storefront-runtime/links"
import {
  StorefrontArtwork,
  StorefrontPrice,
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
import type { PublicCatalogItem } from "../../../storefront-contracts/src/resources"
import { useChatAvailable, useDetail } from "./detail-context"

/** One board line: thumbnail, name, category and availability, price. */
export function BoardRow({ item }: { item: PublicCatalogItem }) {
  const detail = useDetail()
  const chat = useChatAvailable()
  const meta = [item.category?.name, availabilityLabel(item.availability)]
    .filter(Boolean)
    .join(" · ")
  return (
    <Item
      size="sm"
      className="mh-row"
      render={
        detail?.linkable ? (
          // biome-ignore lint/a11y/useAnchorContent: Item renders the row content into this anchor.
          // biome-ignore lint/a11y/useAnchorContent: Button renders its visible children into this anchor.
          <a href={storefrontItemHref(item.id)} />
        ) : (
          <button type="button" />
        )
      }
      onClick={(event) => {
        if (detail?.linkable)
          handleStorefrontItemClick(event, () =>
            detail.open(item, event.currentTarget),
          )
        else detail?.open(item, event.currentTarget)
      }}
    >
      <ItemMedia variant="image" className="mh-thumb">
        <StorefrontArtwork item={item} slot="thumb" />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{item.name}</ItemTitle>
        {meta ? <ItemDescription>{meta}</ItemDescription> : null}
      </ItemContent>
      <ItemActions>
        <StorefrontPrice item={item} chatAvailable={chat(item)} />
      </ItemActions>
    </Item>
  )
}
