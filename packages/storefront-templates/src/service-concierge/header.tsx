"use client"

import { StorefrontBrandMark } from "@ewatrade/storefront-runtime/brand-mark"
import { Button } from "@ewatrade/ui"
import type { StorefrontBusinessLogo } from "../../../storefront-contracts/src/resources"

/** Header with the shared Button navigation from the approved Concierge preview. */
export function ServiceConciergeHeader({
  name,
  logo,
  pages,
  current,
  onPageChange,
}: {
  name: string
  logo?: StorefrontBusinessLogo | null
  pages: { key: string }[]
  current: string
  onPageChange?: (key: string) => void
}) {
  return (
    <header className="cv-header sc-header">
      <div className="cv-wrap">
        <p className="sc-brand">
          <StorefrontBrandMark name={name} logo={logo}>
            {name}
          </StorefrontBrandMark>
        </p>
        <nav aria-label="Storefront pages">
          {pages.map((entry) => (
            <Button
              key={entry.key}
              size="sm"
              variant={current === entry.key ? "secondary" : "ghost"}
              aria-current={current === entry.key ? "page" : undefined}
              render={
                // biome-ignore lint/a11y/useAnchorContent: Button renders its visible children into this anchor.
                <a
                  href={entry.key === "home" ? "/" : `/${entry.key}`}
                  onClick={
                    onPageChange
                      ? (event) => {
                          event.preventDefault()
                          onPageChange(entry.key)
                        }
                      : undefined
                  }
                />
              }
            >
              {entry.key === "home" ? "Home" : "About"}
            </Button>
          ))}
        </nav>
      </div>
    </header>
  )
}
