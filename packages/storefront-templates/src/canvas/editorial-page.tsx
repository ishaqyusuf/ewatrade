"use client"

import { useStorefrontCatalog } from "@ewatrade/storefront-runtime/react"
import { Button } from "@ewatrade/ui"
import {
  type ReactNode,
  type RefObject,
  createContext,
  useContext,
  useRef,
  useState,
} from "react"
import {
  catalogListingFiltered,
  catalogListingQuery,
  catalogListingShowsControls,
} from "../shared/catalog-listing"
import { useCommerceDetail } from "../shared/commerce-detail"
import { ShopfrontIcon } from "./shopfront-icons"

// The shoppable cover and the grid must share one selection, history owner and focus return.
const EditorialContext = createContext<{
  detail: ReturnType<typeof useCommerceDetail>
  search: RefObject<HTMLInputElement | null>
  controls: boolean
  toolsOpen: boolean
  setToolsOpen: (open: boolean) => void
} | null>(null)
export function useEditorialPage() {
  return useContext(EditorialContext)
}

export function EditorialPage({
  children,
  domain,
  syncUrl,
  after,
  minItems,
}: {
  children: ReactNode
  domain: string
  syncUrl: boolean
  after?: string
  minItems?: number
}) {
  const catalog = useStorefrontCatalog()
  const detail = useCommerceDetail({
    domain,
    initial: catalog.highlightedItem,
    history: syncUrl ? "push" : "none",
  })
  const query = catalogListingQuery(catalog.query)
  const active = Boolean(catalogListingFiltered(query) || query.sort || after)
  const controls = catalogListingShowsControls(catalog, active, minItems)
  const [toolsOpen, setToolsOpen] = useState(active)
  const search = useRef<HTMLInputElement>(null)
  return (
    <EditorialContext.Provider
      value={{ detail, controls, search, toolsOpen, setToolsOpen }}
    >
      {children}
    </EditorialContext.Provider>
  )
}

export function EditorialSearch() {
  const context = useEditorialPage()
  if (!context?.controls) return null
  return (
    <Button
      variant="ghost"
      size="icon"
      className="cv-icon-button"
      type="button"
      aria-label="Search collection"
      onClick={() => {
        context.setToolsOpen(true)
        requestAnimationFrame(() => {
          const field = context.search.current
          field?.focus({ preventScroll: true })
          field?.scrollIntoView({ block: "center" })
        })
      }}
    >
      <ShopfrontIcon name="search" />
    </Button>
  )
}
