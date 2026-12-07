import {
  type PrivateObjectPort,
  PrivateObjectStorageError,
  assertPrivateObjectServer,
  privateObjectOperationSignal,
} from "./object-storage"

/** Tiles are at most a few hundred CSS pixels; 320 px WebP is well under this. */
export const ATTACHMENT_THUMBNAIL_MAX_BYTES = 256 * 1024
export const ATTACHMENT_THUMBNAIL_CONTENT_TYPE = "image/webp"
/** Bump with the rendering settings so cached thumbnails are revalidated. */
export const ATTACHMENT_THUMBNAIL_REVISION = "t1"

const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
])

/** Private photo attachments whose originals get a small tile thumbnail. */
const ORIGINAL_PATH =
  /^((?:orders\/attachments|services\/evidence|assistant\/attachments)\/[a-zA-Z0-9_-]{1,128}\/[a-zA-Z0-9_-]{1,128}\/[a-zA-Z0-9_-]{1,128}\/[a-f0-9]{64})\.(?:jpg|png|webp|heic|heif)$/

export function isAttachmentThumbnailSource(contentType: string) {
  return IMAGE_TYPES.has(contentType)
}

/**
 * The thumbnail sits next to its content-addressed original, so it is never
 * recorded separately: whoever deletes the original derives this path too.
 * Null for anything that is not a private photo attachment original.
 */
export function attachmentThumbnailStoragePath(originalPath: string) {
  const match = ORIGINAL_PATH.exec(originalPath)
  return match ? `${match[1]}.thumb.webp` : null
}

/** Strong validators: an original's bytes never change for its digest. */
export function attachmentContentEtag(
  contentDigest: string,
  variant: "original" | "thumbnail",
) {
  return variant === "original"
    ? `"${contentDigest}"`
    : `"${contentDigest}.${ATTACHMENT_THUMBNAIL_REVISION}"`
}

function isWebp(bytes: Uint8Array) {
  return (
    bytes.byteLength >= 12 &&
    String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP"
  )
}

/**
 * Thumbnail objects for one private store. Reads are bounded and must be a
 * WebP; a missing or unusable thumbnail reads as null so callers regenerate.
 * Callers authorize access to the original before any call.
 */
export function createAttachmentThumbnailStore(input: {
  port: PrivateObjectPort<string>
  configured: () => boolean
}) {
  assertPrivateObjectServer()
  function path(originalPath: string) {
    if (!input.configured())
      throw new PrivateObjectStorageError("STORAGE_UNAVAILABLE")
    const thumbnail = attachmentThumbnailStoragePath(originalPath)
    if (!thumbnail) throw new PrivateObjectStorageError("INVALID_OBJECT")
    return thumbnail
  }
  async function read(request: {
    originalPath: string
    abortSignal?: AbortSignal
  }): Promise<Uint8Array | null> {
    const thumbnail = path(request.originalPath)
    const signal = privateObjectOperationSignal(request.abortSignal)
    let response: Awaited<ReturnType<typeof input.port.get>>
    try {
      response = await input.port.get(thumbnail, {
        access: "private",
        useCache: false,
        abortSignal: signal,
      })
    } catch {
      throw new PrivateObjectStorageError("STORAGE_UNAVAILABLE")
    }
    if (!response) return null
    const reader = response.stream.getReader()
    try {
      if (
        response.contentType !== ATTACHMENT_THUMBNAIL_CONTENT_TYPE ||
        (response.sizeBytes !== null &&
          response.sizeBytes > ATTACHMENT_THUMBNAIL_MAX_BYTES)
      )
        return null
      const chunks: Uint8Array[] = []
      let total = 0
      while (true) {
        signal.throwIfAborted()
        const result = await reader.read()
        if (result.done) break
        total += result.value.byteLength
        if (total > ATTACHMENT_THUMBNAIL_MAX_BYTES) return null
        chunks.push(result.value)
      }
      const bytes = new Uint8Array(total)
      let offset = 0
      for (const chunk of chunks) {
        bytes.set(chunk, offset)
        offset += chunk.byteLength
      }
      return isWebp(bytes) ? bytes : null
    } catch {
      throw new PrivateObjectStorageError("STORAGE_UNAVAILABLE")
    } finally {
      void reader.cancel().catch(() => undefined)
      reader.releaseLock()
    }
  }
  return {
    read,
    /** Write-once; a concurrent writer winning the race is also success. */
    async write(request: {
      originalPath: string
      bytes: Uint8Array
      abortSignal?: AbortSignal
    }) {
      const thumbnail = path(request.originalPath)
      if (
        request.bytes.byteLength > ATTACHMENT_THUMBNAIL_MAX_BYTES ||
        !isWebp(request.bytes)
      )
        throw new PrivateObjectStorageError("INVALID_OBJECT")
      try {
        await input.port.put(thumbnail, request.bytes.slice(), {
          access: "private",
          addRandomSuffix: false,
          allowOverwrite: false,
          cacheControlMaxAge: 60,
          contentType: ATTACHMENT_THUMBNAIL_CONTENT_TYPE,
          abortSignal: privateObjectOperationSignal(request.abortSignal),
        })
      } catch {
        if (!(await read(request).catch(() => null)))
          throw new PrivateObjectStorageError("STORAGE_UNAVAILABLE")
      }
    },
    async remove(request: { originalPath: string; abortSignal?: AbortSignal }) {
      const thumbnail = path(request.originalPath)
      if (!input.port.delete)
        throw new PrivateObjectStorageError("STORAGE_UNAVAILABLE")
      try {
        await input.port.delete(thumbnail, {
          abortSignal: privateObjectOperationSignal(request.abortSignal),
        })
      } catch {
        throw new PrivateObjectStorageError("STORAGE_UNAVAILABLE")
      }
    },
  }
}
