"use client"

import { Button } from "@ewatrade/ui"

import {
  handleStorefrontItemClick,
  storefrontItemHref,
} from "@ewatrade/storefront-runtime/links"
import { StorefrontArtwork } from "@ewatrade/storefront-runtime/primitives"
import { useStorefrontCatalog } from "@ewatrade/storefront-runtime/react"
import {
  type ReactNode,
  type RefObject,
  createContext,
  useContext,
  useRef,
  useState,
} from "react"
import type { StorefrontComposition } from "../../../storefront-contracts/src/manifest"
import type { PublicCatalogItem } from "../../../storefront-contracts/src/resources"
import {
  catalogListingFiltered,
  catalogListingQuery,
  catalogListingShowsControls,
} from "../shared/catalog-listing"
import { useCommerceDetail } from "../shared/commerce-detail"
import { canvasVersion } from "./manifests"
import { ShopfrontIcon } from "./shopfront-icons"

export function isAtelier(
  template: { key: string; version: string },
  source = template.key,
) {
  return (
    template.key === "retail-editorial" &&
    template.version === canvasVersion &&
    source === template.key
  )
}

export function atelierPalette(theme: StorefrontComposition["theme"]) {
  return {
    ...(theme.background.toLowerCase() === "#ffffff"
      ? { "--at-paper": "#f8f5ee" }
      : {}),
    ...(theme.accent.toLowerCase() === "#171717"
      ? { "--at-title": "#68261c" }
      : {}),
  }
}

// The spread and the grid must share one selection, history owner and focus return.
const AtelierContext = createContext<{
  detail: ReturnType<typeof useCommerceDetail>
  search: RefObject<HTMLInputElement | null>
  controls: boolean
  toolsOpen: boolean
  setToolsOpen: (open: boolean) => void
} | null>(null)
export function useAtelier() {
  return useContext(AtelierContext)
}

export function AtelierPage({
  children,
  domain,
  syncUrl,
  after,
}: { children: ReactNode; domain: string; syncUrl: boolean; after?: string }) {
  const catalog = useStorefrontCatalog()
  const detail = useCommerceDetail({
    domain,
    initial: catalog.highlightedItem,
    history: syncUrl ? "push" : "none",
  })
  const query = catalogListingQuery(catalog.query)
  const active = Boolean(catalogListingFiltered(query) || query.sort || after)
  const controls = catalogListingShowsControls(catalog, active)
  const [toolsOpen, setToolsOpen] = useState(active)
  const search = useRef<HTMLInputElement>(null)
  return (
    <AtelierContext.Provider
      value={{ detail, controls, search, toolsOpen, setToolsOpen }}
    >
      {children}
    </AtelierContext.Provider>
  )
}

export function AtelierSearch() {
  const context = useAtelier()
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

function Plate({
  item,
  primary = false,
}: { item: PublicCatalogItem; primary?: boolean }) {
  const context = useAtelier()
  return (
    <a
      className={primary ? "at-portrait" : "at-inset"}
      href={storefrontItemHref(item.id)}
      onClick={(event) =>
        context &&
        handleStorefrontItemClick(event, () =>
          context.detail.open(item, event.currentTarget),
        )
      }
    >
      <StorefrontArtwork
        item={item}
        slot={primary ? "feature" : "card"}
        priority={primary}
      />
      <span className="at-caption">
        <span>{item.name}</span>
        <ShopfrontIcon name="arrow" />
      </span>
    </a>
  )
}

function Headline({ children }: { children: ReactNode }) {
  // Keep the editor's contentEditable field intact.
  if (typeof children !== "string") return children
  const split = children.trimEnd().lastIndexOf(" ")
  return split > 0 ? (
    <>
      {children.slice(0, split + 1)}
      <em>{children.slice(split + 1)}</em>
    </>
  ) : (
    children
  )
}

export function AtelierIntro({
  headline,
  tagline,
  browse,
  cover,
}: {
  headline: ReactNode
  tagline: ReactNode
  browse: boolean
  cover?: string
}) {
  const { items } = useStorefrontCatalog()
  const [page, setPage] = useState(0)
  const touch = useRef<{ x: number; y: number } | null>(null)
  // The merchant's cover takes the first of six slots. Never skip a product between pairs.
  const offset = cover ? 1 : 0
  const slots = Math.min(6, offset + (browse ? items.length : 0))
  const count = Math.ceil(slots / 2)
  const index = count ? page % count : 0
  const first = index * 2 - offset
  const lead = browse ? items[first] : null
  const inset = browse ? items[first + 1] : null
  const turn = (delta: number) => setPage((index + count + delta) % count)
  const image = cover && index === 0
  const long = typeof headline === "string" && headline.length > 24
  return (
    <div
      className={`at-spread${lead || image ? "" : " at-text"}`}
      onTouchStart={(event) => {
        const point = event.touches[0]
        touch.current = point ? { x: point.clientX, y: point.clientY } : null
      }}
      onTouchEnd={(event) => {
        const point = event.changedTouches[0]
        const start = touch.current
        touch.current = null
        if (!point || !start || count < 2) return
        const dx = point.clientX - start.x
        if (
          Math.abs(dx) > 55 &&
          Math.abs(dx) > Math.abs(point.clientY - start.y) * 1.5
        )
          turn(dx < 0 ? 1 : -1)
      }}
    >
      <div className={long ? "at-copy at-long" : "at-copy"}>
        <h1>
          <Headline>{headline}</Headline>
        </h1>
        <p className="cv-lede">{tagline}</p>
        {browse && items.length > 0 && (
          <a className="at-browse" href="#collection">
            Shop the collection <ShopfrontIcon name="arrow" />
          </a>
        )}
      </div>
      {image ? (
        <div className="at-portrait">
          <img src={cover} alt="" width={1200} height={560} />
        </div>
      ) : lead ? (
        <Plate item={lead} primary />
      ) : null}
      {inset && <Plate item={inset} />}
      {count > 1 && (
        <div className="at-turn">
          <Button
            variant="ghost"
            size="icon"
            type="button"
            className="cv-icon-button"
            aria-label="Previous feature"
            onClick={() => turn(-1)}
          >
            <ShopfrontIcon name="arrow" />
          </Button>
          <span aria-live="polite">
            0{index + 1} / 0{count}
          </span>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            className="cv-icon-button"
            aria-label="Next feature"
            onClick={() => turn(1)}
          >
            <ShopfrontIcon name="arrow" />
          </Button>
        </div>
      )}
    </div>
  )
}
