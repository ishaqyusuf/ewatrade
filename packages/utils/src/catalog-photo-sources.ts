/**
 * Responsive sources for catalog photos. The API serves three WebP sizes of
 * every catalog photo (`?variant=thumbnail|card|display`, long edge 320/640/1600,
 * see `CATALOG_PHOTO_VARIANT_MAX_EDGE` in `@ewatrade/catalog`) on the public
 * Store route and the dashboard's private preview routes. Any other URL (bundled
 * artwork, fixtures, external images) is returned untouched.
 */
export type CatalogPhotoSize = "thumbnail" | "card" | "display"

export const CATALOG_PHOTO_SIZE_WIDTHS = {
  thumbnail: 320,
  card: 640,
  display: 1600,
} as const satisfies Record<CatalogPhotoSize, number>

const CATALOG_PHOTO_SIZES = ["thumbnail", "card", "display"] as const

const CATALOG_PHOTO_PATH =
  /^\/api\/catalog\/(?:public\/stores\/[^/]+\/photos\/[^/]+|photos\/(?:suggested\/)?[^/]+\/preview)$/

const RELATIVE_BASE = "http://relative.invalid"

function parseCatalogPhotoUrl(url: string) {
  if (!url.includes("/api/catalog/")) return null
  let parsed: URL
  try {
    parsed = new URL(url, RELATIVE_BASE)
  } catch {
    return null
  }
  if (!CATALOG_PHOTO_PATH.test(parsed.pathname)) return null
  return { parsed, relative: !/^[a-z][a-z\d+.-]*:/i.test(url) }
}

export function isCatalogPhotoUrl(url: string) {
  return parseCatalogPhotoUrl(url) !== null
}

/**
 * The URL of one size, keeping the rest of the query (`v`, `storeId`). The size
 * is always explicit because the routes default differently (public/private
 * preview → display, AI suggestion preview → thumbnail).
 */
export function catalogPhotoSizeUrl(url: string, size: CatalogPhotoSize) {
  const target = parseCatalogPhotoUrl(url)
  if (!target) return url
  const { parsed, relative } = target
  parsed.searchParams.set("variant", size)
  return relative
    ? `${parsed.pathname}${parsed.search}${parsed.hash}`
    : parsed.toString()
}

/**
 * `src` + `srcSet` for an `<img>`. `size` is the largest size offered and the
 * `src` fallback (default display). Pair with a `sizes` hint for the slot so the
 * browser picks the smallest size that stays sharp. Non-catalog URLs get only `src`.
 */
export function catalogPhotoSources(
  url: string,
  { size = "display" }: { size?: CatalogPhotoSize } = {},
): { src: string; srcSet?: string } {
  if (!isCatalogPhotoUrl(url)) return { src: url }
  const largest = CATALOG_PHOTO_SIZES.indexOf(size)
  const offered = CATALOG_PHOTO_SIZES.slice(0, largest + 1)
  return {
    src: catalogPhotoSizeUrl(url, size),
    srcSet: offered
      .map(
        (option) =>
          `${catalogPhotoSizeUrl(url, option)} ${CATALOG_PHOTO_SIZE_WIDTHS[option]}w`,
      )
      .join(", "),
  }
}
