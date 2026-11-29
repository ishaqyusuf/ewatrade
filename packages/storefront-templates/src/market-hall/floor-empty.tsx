"use client"

import {
  useStorefrontCatalog,
  useStorefrontContext,
} from "@ewatrade/storefront-runtime/react"
import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@ewatrade/ui"
import Link from "next/link"
import {
  LISTING_NO_RESULTS,
  catalogListingHref,
} from "../shared/catalog-listing"

/** The floor with nothing to show: no search results, an empty category, or an empty shop. */
export function FloorEmpty({
  filtered,
  after,
}: {
  filtered: boolean
  after?: string
}) {
  const catalog = useStorefrontCatalog()
  const { business } = useStorefrontContext()
  return filtered ? (
    <Empty className="mh-empty">
      <EmptyHeader>
        <EmptyTitle>{LISTING_NO_RESULTS.title}</EmptyTitle>
        <EmptyDescription>{LISTING_NO_RESULTS.description}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          variant="outline"
          nativeButton={false}
          render={
            <Link
              prefetch={false}
              scroll={false}
              href={catalogListingHref(catalog)}
            />
          }
        >
          {LISTING_NO_RESULTS.reset}
        </Button>
      </EmptyContent>
    </Empty>
  ) : (
    <Empty className="mh-empty">
      <EmptyHeader>
        <EmptyTitle>
          {catalog.category
            ? "Nothing in this category yet"
            : "The collection is being prepared"}
        </EmptyTitle>
        <EmptyDescription>
          {catalog.category
            ? "Try another category to see what's available."
            : `Check back soon for new items from ${business.name}.`}
        </EmptyDescription>
      </EmptyHeader>
      {catalog.category || after ? (
        <EmptyContent>
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link prefetch={false} href="/" />}
          >
            Show all items
          </Button>
        </EmptyContent>
      ) : null}
    </Empty>
  )
}
