"use client"

import { Button } from "@ewatrade/ui"
import {
  type CatalogPhotoSize,
  catalogPhotoSizeUrl,
} from "@ewatrade/utils/catalog-photo-sources"
import { useEffect, useState } from "react"

/** Wait before the one automatic retry: a busy server answers 429. */
const RETRY_MS = 1000

/**
 * A private catalog photo at one served size: `thumbnail` (≤320 px) for list
 * rows, strips and avatars, `card` (≤640 px) for grid cards, `display`
 * (≤1600 px) for viewers. Lazy unless `eager`. A failed load is retried once
 * after a second before showing the failure state (a dash for thumbnails).
 */
export function CatalogPhotoPreview({
  assetId,
  storeId,
  label,
  size = "display",
  eager = false,
  className,
}: {
  assetId: string
  storeId: string
  label: string
  size?: CatalogPhotoSize
  /** Visible on open (a viewer's main image): load without waiting for layout. */
  eager?: boolean
  /** Replaces the image classes, e.g. to fill a catalog grid card. */
  className?: string
}) {
  const [attempt, setAttempt] = useState<
    "first" | "waiting" | "retry" | "failed"
  >("first")
  useEffect(() => {
    if (attempt !== "waiting") return
    const timer = setTimeout(() => setAttempt("retry"), RETRY_MS)
    return () => clearTimeout(timer)
  }, [attempt])
  const compact = size === "thumbnail"
  if (attempt === "failed")
    return compact ? (
      <span
        aria-label="Image unavailable"
        className="text-xs text-muted-foreground"
      >
        —
      </span>
    ) : (
      <div className="space-y-3 rounded-xl border bg-muted p-5">
        <output className="block text-sm text-muted-foreground">
          This image could not load.
        </output>
        <Button
          variant="outline"
          type="button"
          onClick={() => setAttempt("retry")}
        >
          Try image again
        </Button>
      </div>
    )
  return (
    <img
      key={attempt === "first" || attempt === "waiting" ? "first" : "retry"}
      src={catalogPhotoSizeUrl(
        `/api/catalog/photos/${encodeURIComponent(assetId)}/preview?storeId=${encodeURIComponent(storeId)}`,
        size,
      )}
      alt={label}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      className={
        className ??
        (compact
          ? "size-9 object-contain"
          : "h-52 w-full rounded-xl border bg-muted object-contain")
      }
      style={attempt === "waiting" ? { visibility: "hidden" } : undefined}
      onError={() =>
        setAttempt((current) => (current === "first" ? "waiting" : "failed"))
      }
    />
  )
}
