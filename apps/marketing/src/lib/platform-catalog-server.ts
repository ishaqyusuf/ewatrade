import "server-only"
import { prisma } from "@ewatrade/db"
import { getPlatformBusinessCatalog } from "@ewatrade/db/queries"
import { headers } from "next/headers"
import { cache } from "react"
import {
  type PlatformCatalogState,
  isLocalPlatformCatalogPreview,
  platformCatalogState,
} from "./platform-catalog"

type Listing = Omit<PlatformCatalogState, "sort"> & {
  sort?: Exclude<PlatformCatalogState["sort"], "featured" | null>
  item?: string
}

// Keyed by a string so metadata and the page share one read per request.
const read = cache(async (slug: string, key: string) => {
  const { after, ...query } = JSON.parse(key) as Listing
  return getPlatformBusinessCatalog(prisma, {
    slug,
    query: {
      q: query.q ?? undefined,
      category: query.category ?? undefined,
      availability: query.availability ?? undefined,
      sort: query.sort ?? undefined,
      item: query.item,
    },
    after: after ?? undefined,
    localQaPreview: isLocalPlatformCatalogPreview(
      (await headers()).get("host"),
    ),
  })
})

/** Opt-in/listing is enforced in the query. */
export function loadPlatformCatalog(slug: string, listing: Listing = {}) {
  return read(slug, JSON.stringify(listing))
}

export const catalogSearch = platformCatalogState
