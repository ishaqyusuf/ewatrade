"use client"

import {
  StorefrontArtwork,
  availabilityLabel,
} from "@ewatrade/storefront-runtime/primitives"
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
import { CatalogListingControls } from "../shared/catalog-controls"
import {
  LISTING_NO_RESULTS,
  catalogListingHasProducts,
  catalogListingHref,
  catalogListingShowsControls,
} from "../shared/catalog-listing"
import { itemPriceLabel } from "./price"
import type { ConciergeCollection } from "./use-concierge"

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
    services,
    service,
    setServiceId,
    query,
    filtered,
  } = state
  return (
    <div className="sc-task">
      <h1>{headline}</h1>
      <p className="cv-lede">{description}</p>
      {catalogListingShowsControls(
        catalog,
        Boolean(filtered || query.sort || after),
      ) ? (
        <CatalogListingControls
          stockFilter={catalogListingHasProducts(catalog)}
          category={catalog.category}
          subcategory={catalog.subcategory}
          query={query}
          label="Search services"
        />
      ) : null}
      {services.length ? (
        <RadioGroup
          className="sc-choices"
          aria-label="Services"
          value={service?.id ?? ""}
          onValueChange={(value) => setServiceId(String(value))}
        >
          {services.map((item) => (
            <FieldLabel key={item.id} htmlFor={`${ids}-${item.id}`}>
              <Field orientation="horizontal">
                <div className="sc-art">
                  <StorefrontArtwork item={item} slot="thumb" />
                </div>
                <FieldContent>
                  <FieldTitle>{item.name}</FieldTitle>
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
      ) : filtered ? (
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
