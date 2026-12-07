"use client"

import {
  type CatalogPhotoSize,
  catalogPhotoSizeUrl,
  catalogPhotoSources,
} from "@ewatrade/utils/catalog-photo-sources"
import { useEffect, useState } from "react"

/** Product grid cards: four columns from 768px, two below; card size at most. */
export const PLATFORM_CARD_SIZES = "(min-width: 768px) 25vw, 50vw"
/** The product page's main photo beside its details. */
export const PLATFORM_MAIN_SIZES = "(min-width: 768px) 45vw, 100vw"

/**
 * Responsive `<img>` attributes for a public catalog photo: srcset up to `size`,
 * async decoding, lazy unless `priority`. Other URLs pass through.
 */
export function platformPhotoProps(
  src: string,
  {
    size = "card",
    sizes = PLATFORM_CARD_SIZES,
    priority = false,
  }: { size?: CatalogPhotoSize; sizes?: string; priority?: boolean } = {},
) {
  const sources = catalogPhotoSources(src, { size })
  return {
    src: sources.src,
    ...(sources.srcSet ? { srcSet: sources.srcSet, sizes } : {}),
    loading: priority ? ("eager" as const) : ("lazy" as const),
    decoding: "async" as const,
    ...(priority ? { fetchPriority: "high" as const } : {}),
  }
}

/** A fixed small thumbnail (≤320 px) of a catalog photo. */
export function platformThumbnailProps(src: string) {
  return {
    src: catalogPhotoSizeUrl(src, "thumbnail"),
    loading: "lazy" as const,
    decoding: "async" as const,
  }
}

/**
 * Covers the artwork; a photo the API refuses simply disappears. The first
 * failure is retried once after a second (a busy server answers 429).
 */
export function PlatformPhoto({ src, alt }: { src: string; alt: string }) {
  const [attempt, setAttempt] = useState<
    "first" | "waiting" | "retry" | "failed"
  >("first")
  useEffect(() => {
    if (attempt !== "waiting") return
    const timer = setTimeout(() => setAttempt("retry"), 1000)
    return () => clearTimeout(timer)
  }, [attempt])
  if (attempt === "failed") return null
  return (
    <img
      key={attempt === "retry" ? "retry" : "first"}
      className="tile-photo"
      {...platformPhotoProps(src)}
      alt={alt}
      style={attempt === "waiting" ? { visibility: "hidden" } : undefined}
      onError={() =>
        setAttempt((current) => (current === "first" ? "waiting" : "failed"))
      }
    />
  )
}
