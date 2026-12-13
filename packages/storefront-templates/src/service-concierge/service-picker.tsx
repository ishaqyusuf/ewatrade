"use client"

import { availabilityLabel } from "@ewatrade/storefront-runtime/primitives"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
  RadioGroup,
  RadioGroupItem,
} from "@ewatrade/ui"
import Link from "next/link"
import type { ReactNode } from "react"
import { ShopfrontListingControls } from "../canvas/shopfront-collection"
import {
  LISTING_NO_RESULTS,
  catalogListingHasProducts,
  catalogListingHref,
  catalogListingShowsControls,
} from "../shared/catalog-listing"
import { itemPriceLabel } from "./price"
import type { ConciergeCollection } from "./use-concierge"
import { ConciergeArtwork } from "./waveform"

/** The task column: headline, search, and the single-choice service list (or its empty state). */
export function ServicePicker({
  state,
  headline,
  description,
  after,
}: {
  state: ConciergeCollection
  headline: ReactNode
  description: ReactNode
  after?: string
}) {
  const {
    ids,
    catalog,
    business,
    products,
    services,
    service,
    setServiceId,
    query,
    filtered,
  } = state
  return (
    <div className="sc-task">
      <h1>
        {headline ??
          (services.length ? (
            <>
              What are you
              <br />
              <em>working on?</em>
            </>
          ) : (
            business.name
          ))}
      </h1>
      {(description ?? services.length) ? (
        <p className="cv-lede">
          {description ?? "Choose a service to see options and prices."}
        </p>
      ) : null}
      {catalogListingShowsControls(
        catalog,
        Boolean(filtered || query.sort || after),
        2,
      ) ? (
        <ShopfrontListingControls
          compact
          key={JSON.stringify([catalog.category, catalog.subcategory, query])}
          stockFilter={catalogListingHasProducts(catalog)}
          category={catalog.category ?? null}
          subcategory={catalog.category ? (catalog.subcategory ?? null) : null}
          query={query}
          label={services.length ? "Search services" : "Search items"}
        />
      ) : null}
      {services.length ? (
        <RadioGroup
          className="sc-choices"
          aria-label="Services"
          value={service?.id ?? ""}
          onValueChange={(value) => setServiceId(String(value))}
        >
          {services.map((item, index) => (
            <FieldLabel key={item.id} htmlFor={`${ids}-${item.id}`}>
              <Field orientation="horizontal">
                <div className="sc-art">
                  <ConciergeArtwork item={item} index={index} />
                </div>
                <FieldContent>
                  <FieldTitle className="sc-name">{item.name}</FieldTitle>
                  {item.description ? (
                    <FieldDescription>{item.description}</FieldDescription>
                  ) : null}
                </FieldContent>
                <span className="sc-price">
                  {itemPriceLabel(item)}
                  {availabilityLabel(item.availability) ? (
                    <span className="sc-availability">
                      {availabilityLabel(item.availability)}
                    </span>
                  ) : null}
                </span>
                <RadioGroupItem value={item.id} id={`${ids}-${item.id}`} />
              </Field>
            </FieldLabel>
          ))}
        </RadioGroup>
      ) : products.length ? null : filtered ? (
        <div className="tf-empty">
          <h2>{LISTING_NO_RESULTS.title}</h2>
          <p>{LISTING_NO_RESULTS.description}</p>
          <Link
            prefetch={false}
            scroll={false}
            href={catalogListingHref(catalog)}
          >
            {LISTING_NO_RESULTS.reset}
          </Link>
        </div>
      ) : (
        <div className="tf-empty">
          <h2>No services listed yet</h2>
          <p>Check back soon for services from {business.name}.</p>
        </div>
      )}
    </div>
  )
}
