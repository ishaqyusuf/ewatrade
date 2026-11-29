"use client"

import { StorefrontPrice } from "@ewatrade/storefront-runtime/primitives"
import { useStorefrontCatalog } from "@ewatrade/storefront-runtime/react"
import { Separator } from "@ewatrade/ui"
import {
  ItemDetailLink,
  type SectionProps,
  useChatAvailable,
} from "./detail-context"
import { marketHallSplit } from "./split"

/** The service counter: services listed beside a product-led floor. */
export function MarketHallCounter({
  section,
  copy,
  editing = false,
}: SectionProps) {
  const catalog = useStorefrontCatalog()
  const chat = useChatAvailable()
  const { counter } = marketHallSplit(catalog.items)
  return (
    <div className="mh-counter">
      <div className="mh-counter-head">
        <h2>{copy("heading")}</h2>
        {section.settings.tagline || editing ? (
          <p>
            {copy("tagline", editing ? "Describe your services…" : "", true)}
          </p>
        ) : null}
      </div>
      {counter.length ? (
        <ul className="mh-counter-list">
          {counter.map((item) => (
            <li key={item.id}>
              <Separator />
              <h3>
                <ItemDetailLink
                  item={item}
                  className="mh-name-link mh-detail-cue"
                >
                  {item.name}
                </ItemDetailLink>
              </h3>
              {item.description ? (
                <p className="mh-counter-copy">{item.description}</p>
              ) : null}
              <div className="mh-counter-row">
                <StorefrontPrice item={item} chatAvailable={chat(item)} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mh-help">
          Listed services appear here when products lead the collection.
        </p>
      )}
    </div>
  )
}
