"use client"

import Link from "next/link"
import type { ReactNode } from "react"
import { DetailDialog } from "./detail-dialog"
import { ProductShelf } from "./product-shelf"
import { ServiceOverview } from "./service-overview"
import { ServicePicker } from "./service-picker"
import { useConciergeCollection } from "./use-concierge"

/** Only the host's current public projection supplies service facts or destinations. */
export function ServiceConciergeCollection({
  domain,
  headline,
  description,
  enquiryHeading,
  after,
}: {
  domain: string
  headline: ReactNode
  description: ReactNode
  enquiryHeading: ReactNode
  after?: string
}) {
  const state = useConciergeCollection(domain)
  const { ids, catalog, business, products, service, listing, setDetailId } =
    state
  return (
    <>
      <div className="sc-concierge">
        <ServicePicker
          state={state}
          headline={headline}
          description={description}
          after={after}
        />
        {service ? (
          <ServiceOverview
            state={state}
            service={service}
            enquiryHeading={enquiryHeading}
          />
        ) : null}
      </div>
      {products.length ? (
        <ProductShelf
          ids={ids}
          businessName={business.name}
          products={products}
          onOpen={setDetailId}
        />
      ) : null}
      {catalog.hasHiddenItems ? (
        <p className="tf-help">A selection of this shop’s items is shown.</p>
      ) : null}
      {catalog.nextCursor || after ? (
        <nav className="tf-pagination" aria-label="More services">
          {catalog.nextCursor ? (
            <Link prefetch={false} href={listing(catalog.nextCursor)}>
              Show more
            </Link>
          ) : null}
          {after ? (
            <Link prefetch={false} href={listing()}>
              Back to start
            </Link>
          ) : null}
        </nav>
      ) : null}
      <DetailDialog state={state} domain={domain} />
    </>
  )
}
