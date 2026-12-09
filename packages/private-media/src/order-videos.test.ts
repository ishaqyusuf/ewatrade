import { afterAll, describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PrivateObjectStorageError } from "./object-storage"
import { createOrderVideoStorage, parseVideoRange } from "./order-videos"

describe("Range header", () => {
  test("reads start-end, open ends and suffixes", () => {
    expect(parseVideoRange(null, 100)).toBeNull()
    expect(parseVideoRange("bytes=0-9", 100)).toEqual({ start: 0, end: 9 })
    expect(parseVideoRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 })
    expect(parseVideoRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 })
    expect(parseVideoRange("bytes=50-500", 100)).toEqual({ start: 50, end: 99 })
  })

  test("refuses ranges past the end", () => {
    expect(parseVideoRange("bytes=100-", 100)).toBe("unsatisfiable")
    expect(parseVideoRange("bytes=9-3", 100)).toBe("unsatisfiable")
    expect(parseVideoRange("items=0-1", 100)).toBeNull()
  })
})

describe("QA videos in the local test store", async () => {
  const root = await mkdtemp(join(tmpdir(), "order-videos-"))
  afterAll(() => rm(root, { recursive: true, force: true }))
  const environment = { APP_ENV: "local", LOCAL_PRIVATE_OBJECTS_DIR: root }
  // A 12-byte MP4 header followed by some payload.
  const bytes = Uint8Array.from([
    0,
    0,
    0,
    24,
    0x66,
    0x74,
    0x79,
    0x70,
    0x69,
    0x73,
    0x6f,
    0x6d,
    ...Array.from({ length: 52 }, (_, index) => index),
  ])
  const target = (
    overrides: Partial<{ contentDigest: string | null; id: string }>,
  ) => ({
    tenantId: "tenant",
    orderId: "order",
    attachmentId: overrides.id ?? "video",
    contentDigest:
      overrides.contentDigest === undefined
        ? createHash("sha256").update(bytes).digest("hex")
        : overrides.contentDigest,
    contentType: "video/mp4",
    sizeBytes: bytes.byteLength,
  })
  const body = (value: Uint8Array) =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(value.subarray(0, 20))
        controller.enqueue(value.subarray(20))
        controller.close()
      },
    })

  test("keeps a video whose size, digest and signature match", async () => {
    const storage = createOrderVideoStorage("QA", environment)
    if (storage.mode !== "api") throw new Error("expected the local store")
    const saved = await storage.write(target({}), body(bytes))
    expect(saved.storagePath).toEndWith(".mp4")

    const whole = await storage.open(target({}), null)
    expect(whole.status).toBe(200)
    expect(
      new Uint8Array(await new Response(whole.body).arrayBuffer()),
    ).toEqual(bytes)

    const part = await storage.open(target({}), { start: 4, end: 7 })
    expect(part.status).toBe(206)
    expect(part.contentRange).toBe(`bytes 4-7/${bytes.byteLength}`)
    expect(
      new TextDecoder().decode(await new Response(part.body).arrayBuffer()),
    ).toBe("ftyp")
  })

  test("keeps a video sent without a digest when size and signature match", async () => {
    const storage = createOrderVideoStorage("QA", environment)
    if (storage.mode !== "api") throw new Error("expected the local store")
    const intent = target({ id: "nodigest", contentDigest: null })
    const saved = await storage.write(intent, body(bytes))
    expect(saved.storagePath).toBe(
      "orders/attachments/tenant/order/nodigest/video.mp4",
    )
    const whole = await storage.open(intent, null)
    expect(
      new Uint8Array(await new Response(whole.body).arrayBuffer()),
    ).toEqual(bytes)
  })

  test("refuses a digest-less video that is the wrong size or not a video", async () => {
    const storage = createOrderVideoStorage("QA", environment)
    if (storage.mode !== "api") throw new Error("expected the local store")
    // More bytes than promised: stopped before the cap is passed.
    await expect(
      storage.write(
        { ...target({ id: "long", contentDigest: null }), sizeBytes: 10 },
        body(bytes),
      ),
    ).rejects.toBeInstanceOf(PrivateObjectStorageError)
    // Fewer bytes than promised.
    await expect(
      storage.write(
        { ...target({ id: "short", contentDigest: null }), sizeBytes: 100 },
        body(bytes),
      ),
    ).rejects.toBeInstanceOf(PrivateObjectStorageError)
    // Right size, but not an MP4/QuickTime file.
    const notVideo = bytes.slice()
    notVideo.set([0x6a, 0x75, 0x6e, 0x6b], 4)
    await expect(
      storage.write(
        target({ id: "junk", contentDigest: null }),
        body(notVideo),
      ),
    ).rejects.toBeInstanceOf(PrivateObjectStorageError)
    // Nothing half-written is left behind for any of them.
    for (const id of ["long", "short", "junk"])
      await expect(
        storage.open(target({ id, contentDigest: null }), null),
      ).rejects.toBeInstanceOf(PrivateObjectStorageError)
  })

  test("refuses bytes that don't match the intent", async () => {
    const storage = createOrderVideoStorage("QA", environment)
    if (storage.mode !== "api") throw new Error("expected the local store")
    await expect(
      storage.write(
        target({ id: "wrong", contentDigest: "a".repeat(64) }),
        body(bytes),
      ),
    ).rejects.toBeInstanceOf(PrivateObjectStorageError)
  })
})

describe("live direct uploads", () => {
  const environment = {
    APP_ENV: "local",
    BLOB_STORE_ID: "store_abc123",
    BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_abc123_secret",
  }
  const target = (contentType: string, sizeBytes: number) => ({
    tenantId: "tenant",
    orderId: "order",
    attachmentId: "file",
    contentDigest: "c".repeat(64),
    contentType,
    sizeBytes,
  })

  test("issue a one-object token for photos, PDFs and videos", async () => {
    const storage = createOrderVideoStorage("LIVE", environment)
    if (storage.mode !== "direct") throw new Error("expected direct uploads")
    const photo = await storage.uploadToken(target("image/jpeg", 6_000_000))
    expect(photo.pathname).toEndWith(".jpg")
    expect(photo.clientToken).toStartWith("vercel_blob_client_")
    const video = await storage.uploadToken(target("video/mp4", 80_000_000))
    expect(video.pathname).toEndWith(".mp4")
    const unhashed = await storage.uploadToken({
      ...target("video/mp4", 80_000_000),
      contentDigest: null,
    })
    expect(unhashed.pathname).toBe(
      "orders/attachments/tenant/order/file/video.mp4",
    )
  })

  test("refuse files past their kind's limit", async () => {
    const storage = createOrderVideoStorage("LIVE", environment)
    if (storage.mode !== "direct") throw new Error("expected direct uploads")
    await expect(
      storage.uploadToken(target("image/jpeg", 11 * 1024 * 1024)),
    ).rejects.toBeInstanceOf(PrivateObjectStorageError)
  })
})
