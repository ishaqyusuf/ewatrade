import { processCatalogPhoto } from "@ewatrade/catalog/photo-processing"
import {
  ATTACHMENT_THUMBNAIL_CONTENT_TYPE,
  ATTACHMENT_THUMBNAIL_MAX_BYTES,
  attachmentContentEtag,
  isAttachmentThumbnailSource,
} from "@ewatrade/private-media/attachment-thumbnails"
import type { Context } from "hono"
import sharp from "sharp"

/**
 * Private attachment delivery. Bytes are content-addressed and write-once, so
 * the browser may keep them for a day, but only in its private cache, keyed
 * to the caller's credentials. Every request still authorizes before a 304.
 */
export const PRIVATE_ATTACHMENT_CACHE_CONTROL = "private, max-age=86400"
export const ATTACHMENT_THUMBNAIL_EDGE = 320
const MAX_PIXELS = 24_000_000

export type AttachmentContentVariant = "original" | "thumbnail"

/** `?variant=` is optional; anything but original/thumbnail is refused. */
export function parseAttachmentContentVariant(
  value: string | undefined,
): AttachmentContentVariant | null {
  if (value === undefined || value === "" || value === "original")
    return "original"
  return value === "thumbnail" ? "thumbnail" : null
}

/** True when the caller already holds these exact bytes. */
export function matchesAttachmentEtag(
  ifNoneMatch: string | undefined,
  etag: string,
) {
  if (!ifNoneMatch) return false
  return ifNoneMatch
    .split(",")
    .map((tag) => tag.trim().replace(/^W\//, ""))
    .some((tag) => tag === "*" || tag === etag)
}

const SECURITY_HEADERS = {
  "Content-Disposition": "inline",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  Vary: "Cookie, Authorization",
}

export function attachmentNotModified(etag: string) {
  return new Response(null, {
    status: 304,
    headers: {
      ETag: etag,
      "Cache-Control": PRIVATE_ATTACHMENT_CACHE_CONTROL,
      Vary: SECURITY_HEADERS.Vary,
    },
  })
}

/**
 * `cache: "revalidate"` is for a thumbnail request answered with the original
 * (rendering failed): the browser checks back so a later thumbnail replaces it.
 */
export function attachmentBytesResponse(input: {
  bytes: Uint8Array
  contentType: string
  etag: string
  cache?: "private" | "revalidate"
}) {
  return new Response(Uint8Array.from(input.bytes), {
    headers: {
      ...SECURITY_HEADERS,
      "Content-Type": input.contentType,
      "Content-Length": String(input.bytes.byteLength),
      "Cache-Control":
        input.cache === "revalidate"
          ? "private, no-cache"
          : PRIVATE_ATTACHMENT_CACHE_CONTROL,
      ETag: input.etag,
    },
  })
}

// Renders are bounded per process, separately from Catalog uploads' own cap.
const MAX_ACTIVE = 2
const MAX_WAITING = 16
let active = 0
const waiting: Array<() => void> = []

async function slot(signal: AbortSignal) {
  if (active < MAX_ACTIVE) {
    active++
    return true
  }
  if (waiting.length >= MAX_WAITING || signal.aborted) return false
  return new Promise<boolean>((resolve) => {
    const take = () => {
      signal.removeEventListener("abort", abort)
      active++
      resolve(true)
    }
    const abort = () => {
      const index = waiting.indexOf(take)
      if (index >= 0) waiting.splice(index, 1)
      resolve(false)
    }
    waiting.push(take)
    signal.addEventListener("abort", abort, { once: true })
  })
}

function release() {
  active--
  waiting.shift()?.()
}

function isWebp(bytes: Uint8Array) {
  return (
    bytes.byteLength >= 12 &&
    Buffer.from(bytes.subarray(0, 4)).toString() === "RIFF" &&
    Buffer.from(bytes.subarray(8, 12)).toString() === "WEBP"
  )
}

/**
 * ≈320 px long edge WebP, auto-oriented, metadata stripped, bounded pixels
 * and time. HEIC goes through the Catalog decoder worker. Null when the photo
 * cannot be rendered or the renderer is saturated; never throws.
 */
export async function renderAttachmentThumbnail(input: {
  bytes: Uint8Array
  contentType: string
  signal?: AbortSignal
}): Promise<Uint8Array | null> {
  if (!isAttachmentThumbnailSource(input.contentType)) return null
  const signal = input.signal
    ? AbortSignal.any([input.signal, AbortSignal.timeout(15_000)])
    : AbortSignal.timeout(15_000)
  if (!(await slot(signal))) return null
  try {
    let output: Uint8Array
    if (
      input.contentType === "image/heic" ||
      input.contentType === "image/heif"
    ) {
      const processed = await processCatalogPhoto({
        bytes: input.bytes,
        contentType: input.contentType,
        signal,
      })
      output = processed.thumbnail.bytes
    } else {
      const image = sharp(input.bytes, {
        failOn: "error",
        limitInputPixels: MAX_PIXELS,
      })
      const metadata = await image.metadata()
      if (
        metadata.format !== input.contentType.slice(6) ||
        (metadata.pages ?? 1) !== 1
      )
        return null
      output = new Uint8Array(
        await image
          .autoOrient()
          .resize({
            width: ATTACHMENT_THUMBNAIL_EDGE,
            height: ATTACHMENT_THUMBNAIL_EDGE,
            fit: "inside",
            withoutEnlargement: true,
          })
          .webp({ quality: 76, effort: 2 })
          .timeout({ seconds: 5 })
          .toBuffer(),
      )
    }
    if (
      signal.aborted ||
      output.byteLength > ATTACHMENT_THUMBNAIL_MAX_BYTES ||
      !isWebp(output)
    )
      return null
    return output
  } catch {
    return null
  } finally {
    release()
  }
}

type ThumbnailStorage<Target> = {
  read(input: {
    target: Target
    abortSignal?: AbortSignal
  }): Promise<Uint8Array>
  readThumbnail(input: {
    target: Target
    abortSignal?: AbortSignal
  }): Promise<Uint8Array | null>
  writeThumbnail(input: {
    target: Target
    bytes: Uint8Array
    abortSignal?: AbortSignal
  }): Promise<void>
}

/** Upload completion: best effort, the content route regenerates on demand. */
export async function storeAttachmentThumbnail<Target>(
  storage: Pick<ThumbnailStorage<Target>, "writeThumbnail">,
  input: { target: Target; bytes: Uint8Array; contentType: string },
) {
  try {
    const thumbnail = await renderAttachmentThumbnail({
      bytes: input.bytes,
      contentType: input.contentType,
      signal: AbortSignal.timeout(8_000),
    })
    if (thumbnail)
      await storage.writeThumbnail({ target: input.target, bytes: thumbnail })
  } catch {
    // The original is stored and recorded; a missing thumbnail is regenerated.
  }
}

/**
 * Answers an already-authorized thumbnail request: the stored thumbnail, else
 * one rendered from the verified original (and persisted), else the original
 * marked for revalidation (404 for HEIC, which browsers cannot show). Errors
 * reading the original propagate.
 */
export async function attachmentThumbnailResponse<Target>(
  context: Context,
  storage: ThumbnailStorage<Target>,
  input: { target: Target; contentDigest: string; contentType: string },
) {
  const etag = attachmentContentEtag(input.contentDigest, "thumbnail")
  const thumbnail = (bytes: Uint8Array) =>
    attachmentBytesResponse({
      bytes,
      contentType: ATTACHMENT_THUMBNAIL_CONTENT_TYPE,
      etag,
    })
  const stored = await storage
    .readThumbnail({ target: input.target })
    .catch(() => null)
  if (stored) return thumbnail(stored)
  const original = await storage.read({ target: input.target })
  const rendered = await renderAttachmentThumbnail({
    bytes: original,
    contentType: input.contentType,
    signal: context.req.raw.signal,
  })
  if (rendered) {
    await storage
      .writeThumbnail({ target: input.target, bytes: rendered })
      .catch(() => undefined)
    return thumbnail(rendered)
  }
  if (input.contentType === "image/heic" || input.contentType === "image/heif")
    return context.json(
      { code: "NO_PREVIEW", error: "No preview for this photo." },
      404,
      { "Cache-Control": "private, no-store" },
    )
  return attachmentBytesResponse({
    bytes: original,
    contentType: input.contentType,
    etag: attachmentContentEtag(input.contentDigest, "original"),
    cache: "revalidate",
  })
}
