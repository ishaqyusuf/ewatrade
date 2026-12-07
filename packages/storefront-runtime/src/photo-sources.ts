import {
  type CatalogPhotoSize,
  catalogPhotoSources,
} from "@ewatrade/utils/catalog-photo-sources"

/**
 * Where a photo sits decides the largest size worth fetching (`size`) and the
 * `sizes` hint the browser uses to pick from the srcset (320/640/1600 w).
 * - card: product grids and category tiles (≤ ~20rem wide).
 * - thumb: list rows, bag lines, small avatars (≤ ~6rem).
 * - detail: the photo in an item dialog, sheet or detail panel.
 * - feature: hero, story and featured-product media (up to half the page).
 */
export const STOREFRONT_PHOTO_SLOTS = {
  card: {
    size: "card",
    sizes: "(min-width: 64rem) 20rem, (min-width: 40rem) 33vw, 50vw",
  },
  thumb: { size: "thumbnail", sizes: "6rem" },
  detail: { size: "display", sizes: "(min-width: 48rem) 32rem, 100vw" },
  feature: { size: "display", sizes: "(min-width: 64rem) 50vw, 100vw" },
} as const satisfies Record<string, { size: CatalogPhotoSize; sizes: string }>
export type StorefrontPhotoSlot = keyof typeof STOREFRONT_PHOTO_SLOTS

/** Wait before the one retry: photo delivery answers 429 while busy decoding. */
export const STOREFRONT_PHOTO_RETRY_MS = 1000

/**
 * Responsive `<img>` attributes for a catalog photo in a slot: srcset for catalog
 * URLs (others pass through), async decoding, lazy unless `priority`.
 */
export type StorefrontPhotoProps = {
  src: string
  srcSet?: string
  sizes?: string
  loading: "eager" | "lazy"
  decoding: "async"
  fetchPriority?: "high"
}

export function storefrontPhotoProps(
  src: string,
  {
    slot = "card",
    sizes,
    priority = false,
  }: { slot?: StorefrontPhotoSlot; sizes?: string; priority?: boolean } = {},
): StorefrontPhotoProps {
  const preset = STOREFRONT_PHOTO_SLOTS[slot]
  const sources = catalogPhotoSources(src, { size: preset.size })
  const props: StorefrontPhotoProps = {
    src: sources.src,
    loading: priority ? "eager" : "lazy",
    decoding: "async",
  }
  if (sources.srcSet) {
    props.srcSet = sources.srcSet
    props.sizes = sizes ?? preset.sizes
  }
  if (priority) props.fetchPriority = "high"
  return props
}
