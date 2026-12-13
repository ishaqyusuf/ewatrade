"use client"

import { useStorefrontCatalog } from "@ewatrade/storefront-runtime/react"
import type { ReactNode } from "react"
import { useNavigation } from "../shared/commerce"
import { Waveform } from "./waveform"

/** About story: authored headline/story copy plus facts read from the current public catalog. */
export function ServiceConciergeStory({
  headline,
  story,
}: { headline: ReactNode; story: ReactNode }) {
  const catalog = useStorefrontCatalog()
  const action = useNavigation()
  const services = catalog.items.filter((item) => item.kind === "SERVICE")
  const products = catalog.items.filter((item) => item.kind === "PRODUCT")
  const productGroups = [
    ...new Set(
      products.map((item) => item.category?.name ?? item.name).filter(Boolean),
    ),
  ]
  const list = (values: string[]) =>
    values.length > 6
      ? `${values.slice(0, 6).join(", ")} and ${values.length - 6} more`
      : values.join(", ")
  const quote =
    services.some((item) => item.options.length) &&
    action.allowed({
      type: "openServiceRequest",
      itemId: services[0]?.id ?? "service",
      offeringId: services[0]?.options[0]?.id ?? "option",
    })
  const message = action.allowed({ type: "openConversation" })
  const howToAsk = quote
    ? `Choose a service on the home page and select Request a quote.${message ? " Use Message for anything else." : ""}`
    : message
      ? "Use Message to ask about a service or product."
      : null
  return (
    <div className="sc-about">
      <div className="sc-about-story">
        <h1>{headline}</h1>
        <p className="cv-lede">{story}</p>
        <Waveform wide />
      </div>
      {services.length || productGroups.length || howToAsk ? (
        <dl className="sc-about-facts">
          {services.length ? (
            <div>
              <dt>Services</dt>
              <dd>{list(services.map((item) => item.name))}</dd>
            </div>
          ) : null}
          {productGroups.length ? (
            <div>
              <dt>Products</dt>
              <dd>{list(productGroups)}</dd>
            </div>
          ) : null}
          {howToAsk ? (
            <div>
              <dt>How to ask</dt>
              <dd>{howToAsk}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
    </div>
  )
}
