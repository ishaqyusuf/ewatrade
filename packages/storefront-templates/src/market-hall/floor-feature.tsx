"use client"

import {
  handleStorefrontItemClick,
  storefrontItemHref,
} from "@ewatrade/storefront-runtime/links"
import {
  StorefrontArtwork,
  StorefrontPrice,
} from "@ewatrade/storefront-runtime/primitives"
import { Button } from "@ewatrade/ui"
import type { PublicCatalogItem } from "../../../storefront-contracts/src/resources"
import { BoardRow } from "./board-row"
import {
  type Copy,
  ItemDetailLink,
  useChatAvailable,
  useDetail,
} from "./detail-context"

/** The featured plinth item followed by the full board of floor items. */
export function FloorFeature({
  feature,
  floor,
  ids,
  copy,
}: {
  feature: PublicCatalogItem
  floor: readonly PublicCatalogItem[]
  ids: string
  copy: Copy
}) {
  const detail = useDetail()
  const chat = useChatAvailable()
  return (
    <>
      <article
        key={feature.id}
        className="mh-plinth"
        aria-labelledby={`${ids}-feature`}
      >
        <ItemDetailLink item={feature} className="mh-plinth-art">
          <StorefrontArtwork item={feature} slot="feature" />
        </ItemDetailLink>
        <div className="mh-plinth-body">
          <h2 id={`${ids}-feature`}>
            <ItemDetailLink item={feature} className="mh-name-link">
              {feature.name}
            </ItemDetailLink>
          </h2>
          <div className="mh-plinth-meta">
            <StorefrontPrice item={feature} chatAvailable={chat(feature)} />
            {feature.category ? <span>{feature.category.name}</span> : null}
          </div>
          {feature.description ? (
            <p className="mh-plinth-copy">{feature.description}</p>
          ) : null}
          <Button
            size="lg"
            render={
              detail?.linkable ? (
                // biome-ignore lint/a11y/useAnchorContent: Button renders its visible children into this anchor.
                <a href={storefrontItemHref(feature.id)} />
              ) : undefined
            }
            onClick={(event) =>
              detail?.linkable
                ? handleStorefrontItemClick(event, () =>
                    detail.open(feature, event.currentTarget),
                  )
                : detail?.open(feature, event.currentTarget)
            }
          >
            {feature.kind === "SERVICE" ? "View service" : "View details"}
          </Button>
        </div>
      </article>
      <section className="mh-board" aria-labelledby={`${ids}-board`}>
        <h3 id={`${ids}-board`}>{copy("board-heading")}</h3>
        <ul className="mh-board-list">
          {floor.map((item) => (
            <li key={item.id}>
              <BoardRow item={item} />
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
