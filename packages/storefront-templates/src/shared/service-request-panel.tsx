"use client"

import { Button } from "@ewatrade/ui"
import type { ReactNode } from "react"
import { useState } from "react"
import type { PublicCatalogItem } from "../../../storefront-contracts/src/resources"

/** Services layout: pick an offering, then open its request options. */
export function ServiceRequestPanel({
  items,
  heading,
  onOpen,
}: {
  items: PublicCatalogItem[]
  heading: ReactNode
  onOpen: (item: PublicCatalogItem, trigger: HTMLElement) => void
}) {
  const [requestItemId, setRequestItemId] = useState(items[0]?.id ?? "")
  return (
    <aside className="tf-request">
      <h2>{heading}</h2>
      <p>
        Choose an offering to view its current options and how to contact the
        business.
      </p>
      {items.length ? (
        <>
          <label>
            Offering
            <select
              value={
                items.some((item) => item.id === requestItemId)
                  ? requestItemId
                  : items[0]?.id
              }
              onChange={(event) => setRequestItemId(event.target.value)}
            >
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <Button
            onClick={(event) => {
              const item =
                items.find((item) => item.id === requestItemId) ?? items[0]
              if (item) onOpen(item, event.currentTarget)
            }}
          >
            View request options ↗
          </Button>
        </>
      ) : null}
      <p className="tf-help">
        A request does not confirm an appointment, price or order.
      </p>
    </aside>
  )
}
