import {
  type CatalogPhotoDerivative,
  type CatalogPhotoVariant,
  catalogPhotoDerivativePath,
} from "@ewatrade/catalog/photo-contracts"
import { createVercelCatalogPhotoDerivativeStorage } from "@ewatrade/catalog/photo-derivatives"
import {
  CATALOG_PHOTO_PROCESSING_VERSION,
  CatalogPhotoProcessingError,
  type ProcessedCatalogPhotoSet,
  processCatalogPhoto,
} from "@ewatrade/catalog/photo-processing"
import { createCatalogPhotoStorageForScope } from "@ewatrade/catalog/photo-storage"
import type { PrismaClient } from "@ewatrade/db"
import {
  type CatalogPhotoCacheTarget,
  completeCatalogPhotoDerivative,
  readCatalogPhotoDerivativeReceipts,
  reserveCatalogPhotoDerivatives,
} from "@ewatrade/db/catalog-photo-derivatives"

/** One requested size. `bytes` is null when the caller's ETag already matches. */
export type CatalogPhotoDelivery = {
  /** Digest of the display bytes; review verdicts and public URLs pin it. */
  displayDigest: string
  contentDigest: string
  sizeBytes: number
  width: number
  height: number
  bytes: Uint8Array | null
}

// Bounds source reads + sharp decodes only. Cached derivative reads are small
// (≤ 2 MB, usually far less) and must not starve a product grid.
let processing = 0
let reading = 0

function delivery(
  set: ProcessedCatalogPhotoSet,
  variant: CatalogPhotoVariant,
): CatalogPhotoDelivery {
  const photo = set[variant]
  return {
    displayDigest: set.display.contentDigest,
    contentDigest: photo.contentDigest,
    sizeBytes: photo.sizeBytes,
    width: photo.width,
    height: photo.height,
    bytes: photo.bytes,
  }
}

/** Routes retain fresh authorization before/after this bounded I/O.
 * A cache hit reads only the requested derivative: its receipt is bound to the
 * trusted original digest and its bytes are digest-verified on read. A miss or
 * any cache failure falls back to verified source processing, never approval. */
export async function loadCatalogPhotoDelivery(
  db: PrismaClient,
  target: CatalogPhotoCacheTarget,
  variant: CatalogPhotoVariant,
  signal: AbortSignal,
  options: { ifNoneMatch?: string | null } = {},
): Promise<CatalogPhotoDelivery> {
  // Local QA bytes use the same bounded codec. They never create LIVE cache
  // receipts or enter the Blob derivative/cleanup lifecycle.
  if (target.scope.dataClassification !== "QA") {
    const cached = await readCachedDerivative(
      db,
      target,
      variant,
      signal,
      options.ifNoneMatch,
    )
    if (cached) return cached
  }
  if (processing >= 4)
    throw new CatalogPhotoProcessingError("PHOTO_PROCESSING_BUSY")
  processing++
  try {
    const bytes = await createCatalogPhotoStorageForScope(target.scope).read({
      ...target,
      abortSignal: signal,
    })
    const processed = await processCatalogPhoto({
      bytes,
      contentType: target.photo.contentType,
      signal,
    })
    if (target.scope.dataClassification !== "QA")
      await storeCatalogPhotoDerivatives(db, target, processed, signal)
    signal.throwIfAborted()
    return delivery(processed, variant)
  } finally {
    processing--
  }
}

async function readCachedDerivative(
  db: PrismaClient,
  target: CatalogPhotoCacheTarget,
  variant: CatalogPhotoVariant,
  signal: AbortSignal,
  ifNoneMatch?: string | null,
): Promise<CatalogPhotoDelivery | null> {
  if (reading >= 32) return null
  reading++
  try {
    const receipts = await readCatalogPhotoDerivativeReceipts(
      db,
      target,
      CATALOG_PHOTO_PROCESSING_VERSION,
    )
    if (!receipts) return null
    const receipt = receipts[variant]
    const facts = {
      displayDigest: receipts.display.contentDigest,
      contentDigest: receipt.contentDigest,
      sizeBytes: receipt.sizeBytes,
      width: receipt.width,
      height: receipt.height,
    }
    if (ifNoneMatch && ifNoneMatch === `"${receipt.contentDigest}"`)
      return { ...facts, bytes: null }
    const bytes = await createVercelCatalogPhotoDerivativeStorage().read(
      target.scope,
      receipt,
      signal,
    )
    return { ...facts, bytes }
  } catch {
    // Missing/corrupt/unknown cache cannot supply bytes; reprocess exact source.
    signal.throwIfAborted()
    return null
  } finally {
    reading--
  }
}

/** Persist a processed set as durable, versioned private derivatives. Failures
 * are swallowed: pending reservations remain cleanup ownership after an
 * uncertain put, and delivery can always reprocess the verified source. */
export async function storeCatalogPhotoDerivatives(
  db: PrismaClient,
  target: CatalogPhotoCacheTarget,
  processed: ProcessedCatalogPhotoSet,
  signal: AbortSignal,
) {
  if (target.scope.dataClassification !== "LIVE") return
  const variants = ["display", "card", "thumbnail"] as const
  const photos = variants.map((variant) => {
    const { bytes: _bytes, ...facts } = processed[variant]
    const photo: CatalogPhotoDerivative = {
      ...facts,
      assetId: target.photo.assetId,
      tenantId: target.scope.tenantId,
      storeId: target.scope.storeId,
      sourceDigest: target.photo.contentDigest,
      processingVersion: CATALOG_PHOTO_PROCESSING_VERSION,
      variant,
      displayDigest: processed.display.contentDigest,
      storageStoreId: target.storageStoreId,
      storagePath: "",
    }
    photo.storagePath = catalogPhotoDerivativePath(photo)
    return photo
  })
  try {
    if (!(await reserveCatalogPhotoDerivatives(db, target, photos))) return
    const storage = createVercelCatalogPhotoDerivativeStorage()
    for (const photo of photos) {
      await storage.write(
        target.scope,
        photo,
        processed[photo.variant].bytes,
        signal,
      )
      await completeCatalogPhotoDerivative(db, photo)
    }
  } catch {
    // Successfully processed authorized output remains deliverable.
  }
}
