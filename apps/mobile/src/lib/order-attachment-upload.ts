import * as Crypto from "expo-crypto"
import { File } from "expo-file-system"
import { getBaseUrl } from "./base-url"
import { getSession } from "./session-store"
import { streamFileUpload } from "./stream-file-upload"

export const ORDER_ATTACHMENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
] as const
export const ORDER_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024
export const ORDER_VIDEO_TYPES = ["video/mp4", "video/quicktime"] as const
export const ORDER_VIDEO_MAX_BYTES = 100 * 1024 * 1024

function authHeaders() {
  const session = getSession()
  if (!session?.token || !session.profile.businessSlug)
    throw new Error("Sign in again before adding files.")
  return {
    "x-app-authorization": `Bearer ${session.token}`,
    "x-tenant-slug": session.profile.businessSlug,
    ...(session.profile.storeId
      ? { "x-store-id": session.profile.storeId }
      : {}),
    "x-trpc-source": "mobile",
  }
}

const HASH_CHUNK_BYTES = 4 * 1024 * 1024
/** Vercel Blob needs parts of at least 5 MB, except the last. */
const DIRECT_PART_BYTES = 8 * 1024 * 1024

/**
 * A read handle for chunked reads, or null where the platform can't open one
 * (Android opens handles read-write, which a read-only file refuses); callers
 * then fall back to one whole read.
 */
function openHandle(file: File) {
  try {
    return file.open()
  } catch {
    return null
  }
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  )
}

/**
 * The SHA-256 the server checks an upload against, without keeping the file
 * in memory. The server names its storage key by this digest before any bytes
 * arrive, so it has to be known first. Photos and PDFs (10 MB at most) use the
 * native digest on one read; videos (up to 100 MB) are hashed 4 MB at a time.
 */
export async function digestOrderAttachmentFile(uri: string) {
  const file = new File(uri)
  const sizeBytes = file.size
  const handle =
    sizeBytes > ORDER_ATTACHMENT_MAX_BYTES ? openHandle(file) : null
  if (!handle) {
    // Android's native digest accepts typed arrays, not a bare ArrayBuffer.
    const digest = await Crypto.digest(
      Crypto.CryptoDigestAlgorithm.SHA256,
      await file.bytes(),
    )
    return { contentDigest: hex(new Uint8Array(digest)), sizeBytes }
  }
  const { sha256 } = await import("@noble/hashes/sha2.js")
  const hash = sha256.create()
  try {
    for (;;) {
      const chunk = handle.readBytes(HASH_CHUNK_BYTES)
      if (chunk.byteLength === 0) break
      hash.update(chunk)
      // Let the UI breathe between chunks of a long video.
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  } finally {
    handle.close()
  }
  return { contentDigest: hex(hash.digest()), sizeBytes }
}

function uploadError(body: unknown) {
  return new Error(
    body &&
      typeof body === "object" &&
      "error" in body &&
      typeof body.error === "string"
      ? body.error
      : "A file didn't upload. Try again.",
  )
}

/**
 * Sends a file to the API upload path the server named. A local file streams
 * from disk natively; it is never read into JS memory.
 */
export async function uploadOrderAttachment(input: {
  path: string
  uri: string
  contentType: string
}) {
  const { ok, body } = await streamFileUpload({
    url: `${getBaseUrl()}${input.path}`,
    uri: input.uri,
    headers: { ...authHeaders(), "Content-Type": input.contentType },
    // Videos get longer on slow networks.
    timeoutMs: input.contentType.startsWith("video/") ? 10 * 60_000 : 90_000,
  })
  if (!ok) throw uploadError(body)
}

/**
 * Live files go straight to private storage with the one-object token the
 * server issued; the server then checks what arrived (confirmUpload). Large
 * files go up in 8 MB parts read one at a time, so a 100 MB video never sits
 * in memory whole.
 */
export async function uploadOrderAttachmentDirect(input: {
  pathname: string
  clientToken: string
  contentType: string
  uri: string
  onProgress: (percentage: number) => void
}) {
  const { createMultipartUploader, put } = await import("@vercel/blob/client")
  const file = new File(input.uri)
  const total = file.size
  const options = {
    access: "private" as const,
    contentType: input.contentType,
    token: input.clientToken,
  }
  const handle = total > DIRECT_PART_BYTES ? openHandle(file) : null
  if (!handle) {
    await put(input.pathname, (await file.bytes()).buffer, {
      ...options,
      multipart: total > DIRECT_PART_BYTES,
      onUploadProgress: ({ percentage }) => input.onProgress(percentage),
    })
    return
  }
  const uploader = await createMultipartUploader(input.pathname, options)
  const parts: { etag: string; partNumber: number }[] = []
  try {
    for (let partNumber = 1; ; partNumber += 1) {
      const chunk = handle.readBytes(DIRECT_PART_BYTES)
      if (chunk.byteLength === 0) break
      parts.push(await uploader.uploadPart(partNumber, chunk.buffer))
      input.onProgress(
        Math.min(100, ((partNumber * DIRECT_PART_BYTES) / total) * 100),
      )
    }
  } finally {
    handle.close()
  }
  await uploader.complete(parts)
}

type PrivateVariant = "thumbnail" | "original"

/**
 * Authenticated image source for expo-image. Bytes are immutable per id
 * (stored under their digest), and the server sends them private for a day,
 * so the cache key leaves out the token. Tiles ask for the ~320 px WebP
 * thumbnail (photos only); viewers keep the original.
 */
function privateMediaSource(
  kind: string,
  path: string,
  id: string,
  variant: PrivateVariant,
) {
  return {
    uri: `${getBaseUrl()}${path}/${encodeURIComponent(id)}/content${variant === "thumbnail" ? "?variant=thumbnail" : ""}`,
    headers: authHeaders(),
    cacheKey: `${kind}:${id}:${variant}`,
  }
}

/** An order photo, PDF or video; only the business's team can load it. */
export function orderAttachmentSource(
  attachmentId: string,
  variant: PrivateVariant = "original",
) {
  return privateMediaSource(
    "order",
    "/api/orders/attachments",
    attachmentId,
    variant,
  )
}

/** A private Service job photo; only the business's team can load it. */
export function serviceEvidenceSource(
  evidenceId: string,
  variant: PrivateVariant = "original",
) {
  return privateMediaSource(
    "service",
    "/api/services/evidence",
    evidenceId,
    variant,
  )
}

/** A photo sent in an assistant chat; only its sender can load it. */
export function chatAttachmentSource(
  attachmentId: string,
  variant: PrivateVariant = "original",
) {
  return privateMediaSource(
    "assistant",
    "/api/assistant/attachments",
    attachmentId,
    variant,
  )
}
