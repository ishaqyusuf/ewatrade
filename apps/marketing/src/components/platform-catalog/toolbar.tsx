import { PlatformIcon } from "@/components/platform-catalog/icons"
import {
  PLATFORM_CATALOG_SORTS,
  type PlatformCatalogState,
  platformCatalogHref,
} from "@/lib/platform-catalog"
import Link from "next/link"

/**
 * Workshop v2-01 Toolbar: a "Hide sold out" check link and a Sort disclosure
 * menu. Every choice is a plain GET link, so it works without JS and can be shared.
 */
export function PlatformCatalogToolbar({
  slug,
  state,
}: {
  slug: string
  state: PlatformCatalogState
}) {
  const hide = state.availability === "available"
  const sort = state.sort ?? "featured"
  const current =
    PLATFORM_CATALOG_SORTS.find((entry) => entry.key === sort) ??
    PLATFORM_CATALOG_SORTS[0]
  // A changed filter or sort starts again from the first page.
  const base = { ...state, after: null }
  return (
    <div className="tb">
      <Link
        className="tb-check"
        href={platformCatalogHref(slug, {
          ...base,
          availability: hide ? null : "available",
        })}
        aria-current={hide}
        data-testid="platform-hide-sold-out"
      >
        <span className="tb-box" aria-hidden="true">
          {hide ? <PlatformIcon name="check" /> : null}
        </span>
        <span>Hide sold out</span>
        <span className="sr">{hide ? ", on" : ", off"}</span>
      </Link>
      {/* Keyed by the choice so the menu closes after navigating. */}
      <details className="tb-sort" key={`${sort}-${hide}`}>
        <summary data-testid="platform-sort">
          <span className="tb-k">Sort</span>
          <span className="tb-v">{current.label}</span>
          <PlatformIcon name="chev" />
        </summary>
        <ul className="tb-menu" aria-label="Sort products">
          {PLATFORM_CATALOG_SORTS.map((entry) => (
            <li key={entry.key}>
              <Link
                href={platformCatalogHref(slug, { ...base, sort: entry.key })}
                aria-current={entry.key === sort}
              >
                <span className="tb-tick" aria-hidden="true">
                  {entry.key === sort ? <PlatformIcon name="check" /> : null}
                </span>
                {entry.label}
              </Link>
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}
