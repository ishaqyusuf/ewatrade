"use client"

import type { PublicCatalogItem } from "@ewatrade/storefront-contracts"
import { useId } from "react"
import { serviceOptionPriceLabel } from "../shared/service-option-picker"

/** Each chosen option with its own listed price. Quantities are agreed later, so no total. */
export function SelectionSummary({
  service,
  ids,
  blocked,
}: { service: PublicCatalogItem; ids: string[]; blocked: boolean }) {
  const titleId = useId()
  const chosen = service.options.filter((option) => ids.includes(option.id))
  return (
    <section className="sc-selection" aria-labelledby={titleId}>
      <h3 id={titleId}>Listed prices</h3>
      {chosen.length ? (
        <dl className="sc-facts">
          {chosen.map((option) => (
            <div key={option.id}>
              <dt>{option.name}</dt>
              <dd>{serviceOptionPriceLabel(option)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {!chosen.length || blocked ? (
        <output className="tf-help">
          {chosen.length
            ? "Some chosen options can't be requested online. Remove them to request a quote."
            : "Select at least one option to request a quote."}
        </output>
      ) : null}
    </section>
  )
}
