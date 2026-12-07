import type { ShoppingPhotoKind } from "../../../generated/prisma/client"
import type { DbClient } from "../types"
import { ShoppingError } from "./errors"

const PHOTO_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
] as const
/** Same cap as other API-uploaded photos (hosted request limit). */
export const SHOPPING_PHOTO_MAX_BYTES = 4 * 1024 * 1024

export const shoppingPhotoSelect = {
  id: true,
  tenantId: true,
  kind: true,
  contentType: true,
  sizeBytes: true,
  contentDigest: true,
  uploadStatus: true,
  storagePath: true,
  storageProvider: true,
  storageStoreId: true,
  createdByUserId: true,
} as const

/** Photo intent: declared type, size and SHA-256. Bytes follow through the upload route. */
export async function createShoppingPhotoIntent(
  db: DbClient,
  input: {
    tenantId: string
    kind: ShoppingPhotoKind
    contentType: string
    sizeBytes: number
    contentDigest: string
    clientPhotoId?: string | null
    actorUserId: string
  },
) {
  if (
    !(PHOTO_TYPES as readonly string[]).includes(input.contentType) ||
    !Number.isSafeInteger(input.sizeBytes) ||
    input.sizeBytes < 1 ||
    input.sizeBytes > SHOPPING_PHOTO_MAX_BYTES ||
    !/^[a-f0-9]{64}$/.test(input.contentDigest)
  )
    throw new ShoppingError(
      "INVALID_INPUT",
      "Use a JPEG, PNG, WebP or HEIC photo up to 4 MB.",
    )
  const data = {
    tenantId: input.tenantId,
    kind: input.kind,
    contentType: input.contentType,
    sizeBytes: input.sizeBytes,
    contentDigest: input.contentDigest,
    clientPhotoId: input.clientPhotoId ?? null,
    createdByUserId: input.actorUserId,
  }
  const [created] = await db.shoppingPhoto.createManyAndReturn({
    data: [data],
    skipDuplicates: true,
    select: shoppingPhotoSelect,
  })
  if (created) return created
  // Replay of the same client photo id returns the first intent.
  const existing = input.clientPhotoId
    ? await db.shoppingPhoto.findUnique({
        where: {
          tenantId_clientPhotoId: {
            tenantId: input.tenantId,
            clientPhotoId: input.clientPhotoId,
          },
        },
        select: shoppingPhotoSelect,
      })
    : null
  if (!existing) throw new ShoppingError("NOT_FOUND", "Photo not found.")
  return existing
}

export async function readShoppingPhoto(
  db: DbClient,
  input: { tenantId: string; photoId: string },
) {
  const row = await db.shoppingPhoto.findFirst({
    where: { id: input.photoId, tenantId: input.tenantId },
    select: shoppingPhotoSelect,
  })
  if (!row) throw new ShoppingError("NOT_FOUND", "Photo not found.")
  return row
}

export async function markShoppingPhotoUploaded(
  db: DbClient,
  input: {
    tenantId: string
    photoId: string
    storagePath: string
    storageProvider: string
    storageStoreId: string | null
  },
  now = new Date(),
) {
  await db.shoppingPhoto.updateMany({
    where: {
      id: input.photoId,
      tenantId: input.tenantId,
      uploadStatus: "PENDING",
    },
    data: {
      uploadStatus: "AVAILABLE",
      storagePath: input.storagePath,
      storageProvider: input.storageProvider,
      storageStoreId: input.storageStoreId,
      uploadedAt: now,
    },
  })
}

/** A photo id from the client must belong to this business and be the right kind. */
export async function assertShoppingPhotoOwned(
  db: DbClient,
  input: { tenantId: string; photoId: string; kind: ShoppingPhotoKind },
) {
  const row = await db.shoppingPhoto.findFirst({
    where: {
      id: input.photoId,
      tenantId: input.tenantId,
      kind: input.kind,
      uploadStatus: { not: "REVOKED" },
    },
    select: { id: true },
  })
  if (!row) throw new ShoppingError("NOT_FOUND", "Photo not found.")
  return row.id
}
