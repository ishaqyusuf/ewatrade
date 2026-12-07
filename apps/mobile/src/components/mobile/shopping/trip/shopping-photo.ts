import type { CapturedPhoto } from "@/components/mobile/docked-photo-camera"
import { prepareImageForUpload } from "@/lib/prepare-image-for-upload"
import * as Crypto from "expo-crypto"
import { Directory, File, Paths } from "expo-file-system"
import { newClientId, savePhoto } from "./trip-store"

const MAX_BYTES = 4 * 1024 * 1024

function extension(mimeType: string) {
  if (mimeType === "image/png") return "png"
  if (mimeType === "image/webp") return "webp"
  return "jpg"
}

/**
 * Keeps a product photo on this phone until it has uploaded: copied out of
 * the camera cache (which the system may clear) with its size and SHA-256,
 * so the upload intent can be made later without reading it again.
 */
export async function retainShoppingPhoto(
  scopeKey: string,
  photo: CapturedPhoto,
) {
  const localPhotoId = newClientId()
  const directory = new Directory(Paths.document, "shopping-photos")
  directory.create({ idempotent: true, intermediates: true })
  // Camera shots arrive shrunk already; a library pick may be full size.
  const prepared = await prepareImageForUpload({
    uri: photo.uri,
    mimeType: photo.mimeType,
    width: photo.width,
    height: photo.height,
  })
  const mimeType = prepared.mimeType
  const target = new File(directory, `${localPhotoId}.${extension(mimeType)}`)
  const source = new File(prepared.uri)
  source.copy(target)
  try {
    source.delete()
  } catch {
    // The camera's temporary file is already gone.
  }
  const bytes = await target.bytes()
  if (bytes.byteLength > MAX_BYTES)
    throw new Error(
      "This photo is too large. Take it again a little further away.",
    )
  // Android's native digest needs a typed array, not a bare ArrayBuffer.
  const digest = Array.from(
    new Uint8Array(
      await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes),
    ),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("")
  savePhoto(scopeKey, {
    localPhotoId,
    uri: target.uri,
    mimeType,
    sizeBytes: bytes.byteLength,
    digest,
  })
  return localPhotoId
}

export function discardShoppingPhotoFile(uri: string) {
  try {
    new File(uri).delete()
  } catch {
    // Already gone.
  }
}
