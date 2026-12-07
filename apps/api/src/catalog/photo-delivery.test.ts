import { beforeEach, expect, mock, test } from "bun:test"

const digest = (c: string) => c.repeat(64)
const receipt = (variant: string, contentDigest: string) => ({
  variant,
  contentDigest,
  displayDigest: digest("d"),
  sizeBytes: 100,
  width: 10,
  height: 10,
})
const receipts = {
  display: receipt("display", digest("d")),
  card: receipt("card", digest("c")),
  thumbnail: receipt("thumbnail", digest("e")),
}
const calls = {
  sourceReads: 0,
  derivativeReads: [] as string[],
  processed: 0,
}
let cached: typeof receipts | null = receipts

mock.module("@ewatrade/db/catalog-photo-derivatives", () => ({
  readCatalogPhotoDerivativeReceipts: async () => cached,
  reserveCatalogPhotoDerivatives: async () => false,
  completeCatalogPhotoDerivative: async () => 1,
}))
mock.module("@ewatrade/catalog/photo-derivatives", () => ({
  createVercelCatalogPhotoDerivativeStorage: () => ({
    read: async (_scope: unknown, photo: { variant: string }) => {
      calls.derivativeReads.push(photo.variant)
      return new Uint8Array([1, 2, 3])
    },
    write: async () => undefined,
  }),
}))
mock.module("@ewatrade/catalog/photo-storage", () => ({
  createCatalogPhotoStorageForScope: () => ({
    read: async () => {
      calls.sourceReads++
      return new Uint8Array([9])
    },
  }),
}))
mock.module("@ewatrade/catalog/photo-processing", () => {
  const photo = (contentDigest: string) => ({
    bytes: new Uint8Array([7]),
    contentType: "image/webp",
    contentDigest,
    sizeBytes: 1,
    width: 1,
    height: 1,
  })
  return {
    CATALOG_PHOTO_PROCESSING_VERSION: `v1-${digest("0")}`,
    CatalogPhotoProcessingError: class extends Error {},
    processCatalogPhoto: async () => {
      calls.processed++
      return {
        display: photo(digest("d")),
        card: photo(digest("c")),
        thumbnail: photo(digest("e")),
      }
    },
  }
})

const { loadCatalogPhotoDelivery } = await import("./photo-delivery")
const { publicCatalogPhotoCacheHeaders } = await import("./photo-public")

const target = {
  photo: { assetId: "asset_1", contentDigest: digest("a") },
  scope: { tenantId: "t", storeId: "s", dataClassification: "LIVE" },
  storageStoreId: "store_x",
} as unknown as Parameters<typeof loadCatalogPhotoDelivery>[1]
const db = {} as Parameters<typeof loadCatalogPhotoDelivery>[0]
const signal = new AbortController().signal

beforeEach(() => {
  calls.sourceReads = 0
  calls.derivativeReads = []
  calls.processed = 0
  cached = receipts
})

test("a cache hit reads only the requested derivative, never the original", async () => {
  const photo = await loadCatalogPhotoDelivery(db, target, "card", signal)
  expect(calls.sourceReads).toBe(0)
  expect(calls.processed).toBe(0)
  expect(calls.derivativeReads).toEqual(["card"])
  expect(photo.contentDigest).toBe(digest("c"))
  expect(photo.displayDigest).toBe(digest("d"))
  expect(photo.bytes).not.toBeNull()
})

test("a matching ETag on a cache hit skips the byte read", async () => {
  const photo = await loadCatalogPhotoDelivery(
    db,
    target,
    "thumbnail",
    signal,
    {
      ifNoneMatch: `"${digest("e")}"`,
    },
  )
  expect(photo.bytes).toBeNull()
  expect(calls.derivativeReads).toEqual([])
  expect(calls.sourceReads).toBe(0)
})

test("a cache miss processes the verified source and returns the requested size", async () => {
  cached = null
  const photo = await loadCatalogPhotoDelivery(db, target, "thumbnail", signal)
  expect(calls.sourceReads).toBe(1)
  expect(calls.processed).toBe(1)
  expect(photo.contentDigest).toBe(digest("e"))
})

test("only a matching display version is immutable; shared caches hold it an hour", () => {
  const display = digest("d")
  expect(publicCatalogPhotoCacheHeaders(display.slice(0, 16), display)).toEqual(
    {
      "Cache-Control": "public, max-age=31536000, immutable",
      "CDN-Cache-Control": "public, max-age=3600",
    },
  )
  for (const version of [undefined, "f".repeat(16), "dd"])
    expect(
      publicCatalogPhotoCacheHeaders(version, display)["Cache-Control"],
    ).toBe("public, max-age=0, must-revalidate")
})
