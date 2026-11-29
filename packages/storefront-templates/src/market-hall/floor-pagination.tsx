"use client"

import { useStorefrontCatalog } from "@ewatrade/storefront-runtime/react"
import { Button } from "@ewatrade/ui"
import Link from "next/link"
import {
  type CatalogListingQuery,
  catalogListingHref,
} from "../shared/catalog-listing"

/** Show more / Back to start links under the floor. */
export function FloorPagination({
  after,
  query,
}: {
  after?: string
  query: CatalogListingQuery
}) {
  const catalog = useStorefrontCatalog()
  return (
    <nav className="mh-pagination" aria-label="More items">
      {catalog.nextCursor ? (
        <Button
          variant="outline"
          nativeButton={false}
          render={
            <Link
              prefetch={false}
              href={catalogListingHref(catalog, catalog.nextCursor, query)}
            />
          }
        >
          Show more
        </Button>
      ) : null}
      {after ? (
        <Button
          variant="ghost"
          nativeButton={false}
          render={
            <Link
              prefetch={false}
              href={catalogListingHref(catalog, null, query)}
            />
          }
        >
          Back to start
        </Button>
      ) : null}
    </nav>
  )
}
