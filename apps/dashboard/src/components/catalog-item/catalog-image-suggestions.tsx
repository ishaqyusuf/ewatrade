"use client"

import { Button, Dialog, DialogContent, DialogTitle } from "@ewatrade/ui"
import { useState } from "react"

function suggestionSrc(assetId: string, storeId: string, display = false) {
  return `/api/catalog/photos/suggested/${encodeURIComponent(assetId)}/preview?storeId=${encodeURIComponent(storeId)}&variant=${display ? "display" : "thumbnail"}`
}

/**
 * Suggested public AI images, shown above Generate with AI (Workshop
 * dashboard/web-app/catalog/ai-images direction 05). Renders nothing when
 * there are no suggestions; the parent then shows its normal create card.
 */
export function CatalogImageSuggestions({
  storeId,
  assetIds,
  loading,
  disabled,
  itemName,
  onUse,
  onUnavailable,
}: {
  storeId: string
  assetIds: string[]
  loading: boolean
  disabled: boolean
  itemName: string
  onUse(assetId: string): void
  /** The image could not load (removed since); the parent drops it. */
  onUnavailable(assetId: string): void
}) {
  const [preview, setPreview] = useState<string | null>(null)
  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold">✧ Suggested images</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Matched to your name, description and category.
        </p>
      </div>
      {loading ? (
        <>
          <div className="grid grid-cols-3 gap-2.5" aria-hidden>
            {[0, 1, 2].map((key) => (
              <div
                key={key}
                className="aspect-square animate-pulse rounded-2xl bg-muted motion-reduce:animate-none"
              />
            ))}
          </div>
          <output className="block text-xs text-muted-foreground">
            Finding suggestions…
          </output>
        </>
      ) : (
        <ul className="grid grid-cols-3 gap-2.5">
          {assetIds.map((id, index) => (
            <li
              key={id}
              className="relative aspect-square overflow-hidden rounded-2xl bg-muted"
            >
              <button
                type="button"
                className="block size-full"
                aria-label={`Preview suggested image ${index + 1}`}
                onClick={() => setPreview(id)}
              >
                <img
                  src={suggestionSrc(id, storeId)}
                  alt=""
                  className="size-full object-cover"
                  loading="lazy"
                  decoding="async"
                  onError={() => onUnavailable(id)}
                />
              </button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="absolute inset-x-2 bottom-2 h-8 rounded-xl text-xs"
                aria-label={`Use suggested image ${index + 1}`}
                disabled={disabled}
                onClick={() => onUse(id)}
              >
                ＋ Use
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={preview !== null}
        onOpenChange={(open) => {
          if (!open) setPreview(null)
        }}
      >
        <DialogContent className="max-w-md gap-4 rounded-2xl p-4">
          <DialogTitle className="text-sm">Suggested image</DialogTitle>
          {preview ? (
            <img
              src={suggestionSrc(preview, storeId, true)}
              alt={`Suggestion for ${itemName}`}
              className="aspect-square w-full rounded-2xl bg-muted object-contain"
              decoding="async"
            />
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPreview(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={disabled}
              onClick={() => {
                if (preview) onUse(preview)
                setPreview(null)
              }}
            >
              Use this image
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
