import { getBaseUrl } from "@/lib/base-url"
import { prepareImageForUpload } from "@/lib/prepare-image-for-upload"
import { getSession } from "@/lib/session-store"
import { streamFileUpload } from "@/lib/stream-file-upload"
import type { RouterInputs } from "@ewatrade/api/trpc/routers/_app"
import * as Crypto from "expo-crypto"
import { File } from "expo-file-system"

/** Server limit for a shopping photo (JPEG/PNG/WebP/HEIC). */
const MAX_BYTES = 4 * 1024 * 1024

type CreateIntent = (
  input: RouterInputs["shopping"]["photos"]["createIntent"],
) => Promise<{ photoId: string; status: string; uploadPath: string }>

/**
 * Uploads a receipt photo: shrink, digest, declare the intent, then PUT the
 * bytes. The same `clientPhotoId` returns the same intent, so a retry after a
 * dropped connection does not create a second photo. Resolves with the photo
 * id to pass to `trips.reconcile`.
 */
export async function uploadShoppingReceiptPhoto(input: {
  image: { uri: string; mimeType: string; width?: number; height?: number }
  clientPhotoId: string
  createIntent: CreateIntent
}) {
  const session = getSession()
  if (!session?.token || !session.profile.businessSlug)
    throw new Error("Sign in again before uploading the receipt.")
  const image = await prepareImageForUpload(input.image, {
    maxBytes: MAX_BYTES,
  })
  const bytes = await new File(image.uri).bytes()
  // Android's native digest takes a typed array, not a bare ArrayBuffer.
  const digest = Array.from(
    new Uint8Array(
      await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes),
    ),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("")
  const intent = await input.createIntent({
    kind: "RECEIPT",
    contentType: image.mimeType,
    sizeBytes: bytes.byteLength,
    contentDigest: digest,
    clientPhotoId: input.clientPhotoId,
  })
  if (intent.status === "AVAILABLE") return intent.photoId
  const { ok, body } = await streamFileUpload({
    url: `${getBaseUrl()}${intent.uploadPath}`,
    uri: image.uri,
    headers: {
      "Content-Type": image.mimeType,
      "x-app-authorization": `Bearer ${session.token}`,
      "x-tenant-slug": session.profile.businessSlug,
      "x-trpc-source": "mobile",
    },
    timeoutMs: 90_000,
  })
  if (!ok) {
    const message =
      body &&
      typeof body === "object" &&
      "error" in body &&
      typeof body.error === "string"
        ? body.error
        : "The receipt photo did not upload. Try again."
    throw new Error(message)
  }
  return intent.photoId
}

/** Authenticated source for a shopping photo (product or receipt). */
export function shoppingPhotoSource(
  photoId: string,
  variant: "thumbnail" | "full" = "thumbnail",
) {
  const session = getSession()
  if (!session?.token || !session.profile.businessSlug) return null
  const query = variant === "thumbnail" ? "?variant=thumbnail" : ""
  return {
    uri: `${getBaseUrl()}/api/shopping/photos/${encodeURIComponent(photoId)}/content${query}`,
    cacheKey: `shopping-photo:${photoId}:${variant}`,
    headers: {
      "x-app-authorization": `Bearer ${session.token}`,
      "x-tenant-slug": session.profile.businessSlug,
    },
  }
}
