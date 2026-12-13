"use client"

import { StorefrontBrandMark } from "@ewatrade/storefront-runtime/brand-mark"
import { Button } from "@ewatrade/ui"
import type { StorefrontBusinessLogo } from "../../../storefront-contracts/src/resources"

/** Header with the shared Button navigation from the approved Concierge preview. */
export function ServiceConciergeHeader({
  name,
  hasServices,
  logo,
  pages,
  current,
  onPageChange,
}: {
  name: string
  hasServices: boolean
  logo?: StorefrontBusinessLogo | null
  pages: { key: string }[]
  current: string
  onPageChange?: (key: string) => void
}) {
  return (
    <header className="cv-header sc-header">
      <div className="cv-wrap">
        <Button
          className="sc-brand"
          variant="ghost"
          render={
            // biome-ignore lint/a11y/useAnchorContent: the shared Button supplies the name and mark.
            <a
              href="/"
              onClick={
                onPageChange
                  ? (event) => {
                      event.preventDefault()
                      onPageChange("home")
                    }
                  : undefined
              }
            />
          }
        >
          {!logo && (
            <svg aria-hidden="true" viewBox="0 0 40 40" fill="currentColor">
              <path
                d="M4 14v12M14 5v30M24 9v22M34 16v8"
                stroke="currentColor"
                strokeWidth="7"
                strokeLinecap="round"
              />
            </svg>
          )}
          <StorefrontBrandMark name={name} logo={logo}>
            {name}
          </StorefrontBrandMark>
        </Button>
        <nav aria-label="Storefront pages">
          {pages.map((entry) => (
            <Button
              key={entry.key}
              size="sm"
              variant="ghost"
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
              {entry.key === "home"
                ? hasServices
                  ? "Services"
                  : "Home"
                : "About"}
            </Button>
          ))}
        </nav>
      </div>
    </header>
  )
}
