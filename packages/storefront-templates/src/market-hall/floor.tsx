"use client"

import { useStorefrontCatalog } from "@ewatrade/storefront-runtime/react"
import { Tabs, TabsContent } from "@ewatrade/ui"
import { useId } from "react"
import {
  catalogCategoryNavVisible,
  catalogListingFiltered,
  catalogListingQuery,
} from "../shared/catalog-listing"
import type { SectionProps } from "./detail-context"
import { FloorAside } from "./floor-aside"
import { FloorEmpty } from "./floor-empty"
import { FloorFeature } from "./floor-feature"
import { FloorPagination } from "./floor-pagination"
import { marketHallFeature, marketHallSplit } from "./split"
import { useWide } from "./use-wide"

/** The hall floor: aside with categories beside the featured plinth and item board. */
export function MarketHallFloor({
  section,
  copy,
  after,
  editing = false,
}: SectionProps & { after?: string }) {
  const catalog = useStorefrontCatalog()
  const ids = useId()
  const [root, wide] = useWide<HTMLDivElement>(960)
  const { floor } = marketHallSplit(catalog.items)
  const feature = marketHallFeature(floor)
  const query = catalogListingQuery(catalog.query)
  const filtered = catalogListingFiltered(query)
  const active = catalog.category ?? "all"
  const showCategories =
    section.settings["show-categories"] === true &&
    catalogCategoryNavVisible(catalog.categories)
  return (
    <div className="mh-hall" ref={root}>
      <Tabs
        className="mh-hall-grid"
        value={active}
        orientation={wide ? "vertical" : "horizontal"}
      >
        <FloorAside
          section={section}
          copy={copy}
          editing={editing}
          after={after}
          wide={wide}
          query={query}
          filtered={filtered}
          showCategories={showCategories}
        />
        <TabsContent value={active} className="mh-floor">
          {feature ? (
            <FloorFeature
              feature={feature}
              floor={floor}
              ids={ids}
              copy={copy}
            />
          ) : (
            <FloorEmpty filtered={filtered} after={after} />
          )}
        </TabsContent>
      </Tabs>
      {catalog.hasHiddenItems ? (
        <p className="mh-help">A selection of this shop’s items is shown.</p>
      ) : null}
      {catalog.nextCursor || after ? (
        <FloorPagination after={after} query={query} />
      ) : null}
    </div>
  )
}
