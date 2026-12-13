"use client"

import {
  handleStorefrontItemClick,
  storefrontItemHref,
} from "@ewatrade/storefront-runtime/links"
import { StorefrontArtwork } from "@ewatrade/storefront-runtime/primitives"
import { useStorefrontCatalog } from "@ewatrade/storefront-runtime/react"
import { Button } from "@ewatrade/ui"
import { type ReactNode, useState } from "react"
import type { StorefrontComposition } from "../../../storefront-contracts/src/manifest"
import { useEditorialPage } from "./editorial-page"
import { canvasVersion } from "./manifests"
import { ShopfrontIcon } from "./shopfront-icons"

export function isAssembly(
  template: { key: string; version: string },
  source = template.key,
) {
  return (
    template.key === "component-editorial" &&
    template.version === canvasVersion &&
    source === template.key
  )
}

export function assemblyPalette(theme: StorefrontComposition["theme"]) {
  return {
    ...(theme.background.toLowerCase() === "#ffffff"
      ? { "--as-paper": "#faf9f6" }
      : {}),
    ...(theme.accent.toLowerCase() === "#171717" &&
    theme.background.toLowerCase() === "#ffffff"
      ? { "--as-cover": "#e2e2f8" }
      : {}),
  }
}

export function AssemblyMark() {
  return (
    <svg aria-hidden="true" className="as-mark" viewBox="0 0 50 38">
      {[12, 24, 36].map((cx) => (
        <ellipse
          key={cx}
          cx={cx}
          cy="19"
          rx="8.6"
          ry="16.2"
          transform={`rotate(20 ${cx} 19)`}
          stroke="currentColor"
          strokeWidth="4.4"
          fill="none"
        />
      ))}
    </svg>
  )
}

// The same slot gets the same abstract fallback on the cover, card and dialog.
export function assemblyForm(index: number) {
  return `as-form-${Math.max(0, index) % 8}`
}

const position = (n: number) => String(n).padStart(2, "0")

export function AssemblyIntro({
  headline,
  tagline,
  cover,
  browse,
}: {
  headline: ReactNode
  tagline: ReactNode
  cover?: string
  browse: boolean
}) {
  const { items } = useStorefrontCatalog()
  const page = useEditorialPage()
  const [slide, setSlide] = useState(0)
  const offset = cover ? 1 : 0
  const count = (browse ? items.length : 0) + offset
  const index = count ? slide % count : 0
  const productIndex = index - offset
  const item = browse ? items[productIndex] : undefined
  const long = typeof headline === "string" && headline.length > 24
  return (
    <div className={count ? "as-scene" : "as-scene as-text"}>
      <div className="as-copy">
        <h1 className={long ? "as-long" : undefined}>{headline}</h1>
        <p className="cv-lede">{tagline}</p>
        {browse && items.length > 0 && (
          <Button
            className="cv-btn cv-btn-solid as-shop"
            render={
              <a href="#collection">
                Shop collection <ShopfrontIcon name="arrow" />
              </a>
            }
          />
        )}
      </div>
      {count > 0 && (
        <div className="as-stage">
          {item ? (
            <a
              className={`as-piece ${assemblyForm(productIndex)}`}
              href={storefrontItemHref(item.id)}
              aria-label={`View ${item.name}`}
              onClick={(e) =>
                page &&
                handleStorefrontItemClick(e, () =>
                  page.detail.open(item, e.currentTarget),
                )
              }
            >
              <StorefrontArtwork item={item} slot="feature" priority />
              <span className="as-caption">
                <span>{item.name}</span> <ShopfrontIcon name="plus" />
              </span>
            </a>
          ) : cover ? (
            <img
              className="as-cover"
              src={cover}
              width={1200}
              height={560}
              alt=""
            />
          ) : null}
          {count > 1 && (
            <div className="as-turn">
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label="Previous feature"
                onClick={() => setSlide((index + count - 1) % count)}
              >
                <ShopfrontIcon name="arrow" />
              </Button>
              <span aria-live="polite">
                <span className="cv-sr">{item?.name ?? "Cover"} </span>
                {position(index + 1)} / {position(count)}
              </span>
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label="Next feature"
                onClick={() => setSlide((index + 1) % count)}
              >
                <ShopfrontIcon name="arrow" />
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
