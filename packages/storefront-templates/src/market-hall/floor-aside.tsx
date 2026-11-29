"use client"

import {
  useStorefrontCatalog,
  useStorefrontContext,
} from "@ewatrade/storefront-runtime/react"
import { TabsList, TabsTrigger } from "@ewatrade/ui"
import Link from "next/link"
import type { ReactNode } from "react"
import { CatalogListingControls } from "../shared/catalog-controls"
import {
  type CatalogListingQuery,
  catalogListingHasProducts,
  catalogListingHref,
  catalogListingShowsControls,
  catalogSubcategoryLinks,
} from "../shared/catalog-listing"
import { SubcategoryNav } from "../shared/subcategory-nav"
import type { SectionProps } from "./detail-context"

/** The hall's aside: title, lede, category tabs, subcategory links and listing controls. */
export function FloorAside({
  section,
  copy,
  editing,
  after,
  wide,
  query,
  filtered,
  showCategories,
}: SectionProps & {
  after?: string
  wide: boolean
  query: CatalogListingQuery
  filtered: boolean
  showCategories: boolean
}) {
  const catalog = useStorefrontCatalog()
  const { business } = useStorefrontContext()
  const subcategories = showCategories ? catalogSubcategoryLinks(catalog) : []
  const tab = (value: string, label: ReactNode, href: string) => (
    <TabsTrigger
      key={value}
      value={value}
      nativeButton={false}
      render={<Link prefetch={false} scroll={false} href={href} />}
    >
      {label}
    </TabsTrigger>
  )
  return (
    <div className="mh-aside">
      <h1 className="mh-title">{copy("headline", business.name)}</h1>
      {section.settings.tagline || business.description || editing ? (
        <p className="mh-lede">
          {copy("tagline", business.description ?? "", true)}
        </p>
      ) : null}
      {showCategories ? (
        <TabsList aria-label="Categories" className="mh-tabs">
          {tab(
            "all",
            copy("all-label", "All items"),
            catalogListingHref(null, null, query),
          )}
          {catalog.categories.map((category) =>
            tab(
              category.id,
              category.name,
              catalogListingHref(category.id, null, query),
            ),
          )}
        </TabsList>
      ) : null}
      {subcategories.length ? (
        // Roots stay one tablist; the active root's subcategories follow it as links.
        <SubcategoryNav
          className={wide ? "mh-subtree" : "mh-subtabs"}
          current={catalog.subcategory}
        >
          {subcategories.map((link) => (
            <Link
              prefetch={false}
              scroll={false}
              key={link.id}
              href={catalogListingHref(link.scope, null, query)}
              aria-current={link.current ? "page" : undefined}
            >
              {link.label}
            </Link>
          ))}
        </SubcategoryNav>
      ) : null}
      {catalogListingShowsControls(
        catalog,
        Boolean(filtered || query.sort || after),
      ) ? (
        <CatalogListingControls
          stockFilter={catalogListingHasProducts(catalog)}
          category={catalog.category}
          subcategory={catalog.subcategory}
          query={query}
          stacked={wide}
        />
      ) : null}
    </div>
  )
}
