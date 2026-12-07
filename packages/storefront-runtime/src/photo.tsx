"use client"

import { type ReactNode, useEffect, useRef, useState } from "react"
import {
  STOREFRONT_PHOTO_RETRY_MS,
  type StorefrontPhotoSlot,
  storefrontPhotoProps,
} from "./photo-sources"

/**
 * An error before hydration fires no React event; a finished image with no pixels
 * is broken. A lazy image that hasn't loaded yet is not complete, so it isn't.
 */
export function photoImageBroken(
  image: Pick<HTMLImageElement, "complete" | "naturalWidth"> | null,
) {
  return Boolean(image?.complete && image.naturalWidth === 0)
}

type PhotoAttempt = {
  src: string
  retried: boolean
  state: "ok" | "waiting" | "failed"
}

/**
 * A public catalog photo that swaps to `fallback` (catalog artwork) when delivery
 * fails: revoked review, unpublished Store, removed bytes or a network error. The
 * server re-checks every photo request, so a URL in a cached page can stop working.
 * The first failure is retried once after a second with the same URL (a busy
 * server answers 429), and the image stays hidden while it waits.
 */
export function StorefrontPhoto({
  src,
  alt,
  className,
  slot = "card",
  sizes,
  priority = false,
  width,
  height,
  fallback,
}: {
  src: string
  alt: string
  className?: string
  slot?: StorefrontPhotoSlot
  /** Overrides the slot's `sizes` hint. */
  sizes?: string
  /** Above the fold: eager with high fetch priority. Otherwise lazy. */
  priority?: boolean
  width?: number
  height?: number
  fallback: ReactNode
}) {
  const [attempt, setAttempt] = useState<PhotoAttempt>({
    src,
    retried: false,
    state: "ok",
  })
  const current: PhotoAttempt =
    attempt.src === src ? attempt : { src, retried: false, state: "ok" }
  const image = useRef<HTMLImageElement>(null)
  const fail = () => {
    if (current.state !== "ok") return
    setAttempt({
      src,
      retried: current.retried,
      state: current.retried ? "failed" : "waiting",
    })
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-check per source and per attempt.
  useEffect(() => {
    if (photoImageBroken(image.current)) fail()
  }, [src, current.retried])
  useEffect(() => {
    if (current.state !== "waiting") return
    const timer = setTimeout(
      () => setAttempt({ src, retried: true, state: "ok" }),
      STOREFRONT_PHOTO_RETRY_MS,
    )
    return () => clearTimeout(timer)
  }, [src, current.state])
  if (current.state === "failed") return <>{fallback}</>
  return (
    <img
      // A fresh element makes the browser request the same URL again.
      key={current.retried ? "retry" : "first"}
      ref={image}
      className={className}
      width={width}
      height={height}
      {...storefrontPhotoProps(src, { slot, sizes, priority })}
      alt={alt}
      style={current.state === "waiting" ? { visibility: "hidden" } : undefined}
      onError={fail}
    />
  )
}
