"use client"

import { Button } from "@ewatrade/ui"

/** Header with the shared Button navigation from the approved Concierge preview. */
export function ServiceConciergeHeader({
  name,
  pages,
  current,
  onPageChange,
}: {
  name: string
  pages: { key: string }[]
  current: string
  onPageChange?: (key: string) => void
}) {
  return (
    <header className="cv-header sc-header">
      <div className="cv-wrap">
        <p className="sc-brand">{name}</p>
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
