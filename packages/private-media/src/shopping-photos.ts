import { assertQaProviderAllowed } from "@ewatrade/utils/qa-provider-policy"
import { createAttachmentThumbnailStore } from "./attachment-thumbnails"
import { createLocalTestPrivateObjectPort } from "./local-test-object-port"
import {
  type PrivateObjectDescriptor,
  PrivateObjectStorageError,
  createPrivateObjectStorage,
} from "./object-storage"
import {
  ORDER_ATTACHMENT_EXTENSIONS,
  acceptsOrderAttachmentBytes,
} from "./order-attachments"
import { createVercelPrivateObjectPort } from "./vercel-blob"

/** Product and receipt photos upload through the API: stay under the hosted request cap. */
export const SHOPPING_PHOTO_MAX_BYTES = 4 * 1024 * 1024

export const SHOPPING_PHOTO_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
] as const

export function isShoppingPhotoType(contentType: string) {
  return (SHOPPING_PHOTO_TYPES as readonly string[]).includes(contentType)
}

/** The declared type must match the file's signature. */
export function acceptsShoppingPhotoBytes(
  bytes: Uint8Array,
  contentType: string,
) {
  return (
    isShoppingPhotoType(contentType) &&
    acceptsOrderAttachmentBytes(bytes, contentType)
  )
}

export type ShoppingPhotoFileTarget = {
  tenantId: string
  photoId: string
  kind: "PRODUCT" | "RECEIPT"
  contentDigest: string
  contentType: string
  sizeBytes: number
}

function id(value: string) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(value))
    throw new PrivateObjectStorageError("INVALID_OBJECT")
  return value
}

export function shoppingPhotoStoragePath(target: ShoppingPhotoFileTarget) {
  const extension = ORDER_ATTACHMENT_EXTENSIONS[target.contentType]
  if (
    !extension ||
    !isShoppingPhotoType(target.contentType) ||
    (target.kind !== "PRODUCT" && target.kind !== "RECEIPT") ||
    !/^[a-f0-9]{64}$/.test(target.contentDigest)
  )
    throw new PrivateObjectStorageError("INVALID_OBJECT")
  const folder = target.kind === "PRODUCT" ? "products" : "receipts"
  return `shopping/${folder}/${id(target.tenantId)}/${id(target.photoId)}/${target.contentDigest}.${extension}`
}

/**
 * Same private stores as other team photos: live businesses use private Blob,
 * QA data the local test adapter outside production.
 */
export function createShoppingPhotoStorage(
  dataClassification: "LIVE" | "QA",
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  const config =
    dataClassification === "QA"
      ? {
          ...createLocalTestPrivateObjectPort<string>({ environment }),
          provider: "local_test" as const,
          mode: "test" as const,
        }
      : {
          ...createVercelPrivateObjectPort<string>({
            BLOB_STORE_ID: environment.BLOB_STORE_ID,
            BLOB_READ_WRITE_TOKEN: environment.BLOB_READ_WRITE_TOKEN,
            VERCEL_OIDC_TOKEN: environment.VERCEL_OIDC_TOKEN,
          }),
          provider: "vercel_blob_private" as const,
          mode: "live" as const,
        }
  assertQaProviderAllowed({
    adapter: config.mode,
    operation: "media_analysis",
    tenantDataClassification: dataClassification,
  })
  const objects = createPrivateObjectStorage<string>({
    port: config.port,
    configured: config.configured,
    maxBytes: SHOPPING_PHOTO_MAX_BYTES,
    validateBytes: (bytes, contentType) => {
      if (!acceptsShoppingPhotoBytes(bytes, contentType))
        throw new PrivateObjectStorageError("INTEGRITY_MISMATCH")
    },
  })
  const thumbnails = createAttachmentThumbnailStore({
    port: config.port,
    configured: config.configured,
  })
  const descriptor = (
    target: ShoppingPhotoFileTarget,
  ): PrivateObjectDescriptor<string> => ({
    storagePath: shoppingPhotoStoragePath(target),
    contentDigest: target.contentDigest,
    contentType: target.contentType,
    sizeBytes: target.sizeBytes,
  })
  return {
    provider: config.provider,
    storeId: config.storeId,
    async stage(input: {
      target: ShoppingPhotoFileTarget
      bytes: Uint8Array
      abortSignal?: AbortSignal
    }) {
      const object = descriptor(input.target)
      await objects.write({
        object,
        bytes: input.bytes,
        abortSignal: input.abortSignal,
      })
      return { storagePath: object.storagePath }
    },
    readThumbnail(input: {
      target: ShoppingPhotoFileTarget
      abortSignal?: AbortSignal
    }) {
      return thumbnails.read({
        originalPath: shoppingPhotoStoragePath(input.target),
        abortSignal: input.abortSignal,
      })
    },
    writeThumbnail(input: {
      target: ShoppingPhotoFileTarget
      bytes: Uint8Array
      abortSignal?: AbortSignal
    }) {
      return thumbnails.write({
        originalPath: shoppingPhotoStoragePath(input.target),
        bytes: input.bytes,
        abortSignal: input.abortSignal,
      })
    },
    read(input: {
      target: ShoppingPhotoFileTarget
      abortSignal?: AbortSignal
    }) {
      return objects.read({
        object: descriptor(input.target),
        abortSignal: input.abortSignal,
      })
    },
  }
}
