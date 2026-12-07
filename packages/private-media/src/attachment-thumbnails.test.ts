import { afterAll, describe, expect, test } from "bun:test"
import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  createAssistantAttachmentStorage,
  resolveAssistantAttachmentStorage,
} from "./assistant-attachments"
import {
  ATTACHMENT_THUMBNAIL_MAX_BYTES,
  attachmentContentEtag,
  attachmentThumbnailStoragePath,
  createAttachmentThumbnailStore,
  isAttachmentThumbnailSource,
} from "./attachment-thumbnails"
import { createLocalTestPrivateObjectPort } from "./local-test-object-port"
import { privateObjectDigest } from "./object-storage"
import { createOrderAttachmentStorage } from "./order-attachments"

const digest = "c".repeat(64)
const original = `orders/attachments/ten1/ord1/att1/${digest}.jpg`
const roots: string[] = []

function webp(size = 32) {
  const bytes = new Uint8Array(size)
  bytes.set(new TextEncoder().encode("RIFF"), 0)
  bytes.set(new TextEncoder().encode("WEBP"), 8)
  return bytes
}

async function localStore() {
  const root = await mkdtemp(join(tmpdir(), "attachment-thumbnails-"))
  roots.push(root)
  const environment = {
    APP_ENV: "development",
    LOCAL_PRIVATE_OBJECTS_DIR: root,
  }
  const local = createLocalTestPrivateObjectPort<string>({
    rootDir: root,
    environment,
  })
  return { root, environment, local }
}

afterAll(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true })
})

describe("attachment thumbnails", () => {
  test("derive a sibling path only for private photo originals", () => {
    expect(attachmentThumbnailStoragePath(original)).toBe(
      `orders/attachments/ten1/ord1/att1/${digest}.thumb.webp`,
    )
    expect(
      attachmentThumbnailStoragePath(
        `services/evidence/ten1/job1/ev1/${digest}.heic`,
      ),
    ).toBe(`services/evidence/ten1/job1/ev1/${digest}.thumb.webp`)
    expect(
      attachmentThumbnailStoragePath(
        `assistant/attachments/ten1/conv1/att1/${digest}.png`,
      ),
    ).toBe(`assistant/attachments/ten1/conv1/att1/${digest}.thumb.webp`)
    for (const other of [
      `orders/attachments/ten1/ord1/att1/${digest}.pdf`,
      `orders/attachments/ten1/ord1/att1/${digest}.mp4`,
      `assistant/attachments/ten1/conv1/att1/${digest}.webm`,
      `orders/attachments/ten1/ord1/att1/${digest}.thumb.webp`,
      `orders/attachments/ten1/../att1/${digest}.jpg`,
      `catalog/photos/ten1/st1/as1/${digest}.jpg`,
    ])
      expect(attachmentThumbnailStoragePath(other)).toBeNull()
    expect(isAttachmentThumbnailSource("image/heic")).toBe(true)
    expect(isAttachmentThumbnailSource("application/pdf")).toBe(false)
  })

  test("ETags are strong and differ per variant", () => {
    expect(attachmentContentEtag(digest, "original")).toBe(`"${digest}"`)
    expect(attachmentContentEtag(digest, "thumbnail")).toBe(`"${digest}.t1"`)
  })

  test("writes once, reads back and treats a lost race as success", async () => {
    const { local } = await localStore()
    const store = createAttachmentThumbnailStore(local)
    expect(await store.read({ originalPath: original })).toBeNull()
    await store.write({ originalPath: original, bytes: webp() })
    expect(await store.read({ originalPath: original })).toEqual(webp())
    await store.write({ originalPath: original, bytes: webp(40) })
    expect(await store.read({ originalPath: original })).toEqual(webp())
    await store.remove({ originalPath: original })
    expect(await store.read({ originalPath: original })).toBeNull()
  })

  test("refuses non-WebP or oversized bytes and non-photo originals", async () => {
    const { local } = await localStore()
    const store = createAttachmentThumbnailStore(local)
    await expect(
      store.write({ originalPath: original, bytes: new Uint8Array(32) }),
    ).rejects.toThrow()
    await expect(
      store.write({
        originalPath: original,
        bytes: webp(ATTACHMENT_THUMBNAIL_MAX_BYTES + 1),
      }),
    ).rejects.toThrow()
    await expect(
      store.read({
        originalPath: original.replace(".jpg", ".pdf"),
      }),
    ).rejects.toThrow()
  })

  test("an unusable stored thumbnail reads as missing so it is regenerated", async () => {
    const { local } = await localStore()
    await local.port.put(
      `orders/attachments/ten1/ord1/att1/${digest}.thumb.webp`,
      new Uint8Array(32),
      {
        access: "private",
        abortSignal: AbortSignal.timeout(1000),
        addRandomSuffix: false,
        allowOverwrite: false,
        cacheControlMaxAge: 60,
        contentType: "image/webp",
      },
    )
    const store = createAttachmentThumbnailStore(local)
    expect(await store.read({ originalPath: original })).toBeNull()
  })

  test("order storage reads and writes the thumbnail beside the original", async () => {
    const { environment } = await localStore()
    const storage = createOrderAttachmentStorage("QA", environment)
    const target = {
      tenantId: "ten1",
      orderId: "ord1",
      attachmentId: "att1",
      contentDigest: digest,
      contentType: "image/jpeg",
      sizeBytes: 10,
    }
    expect(await storage.readThumbnail({ target })).toBeNull()
    await storage.writeThumbnail({ target, bytes: webp() })
    expect(await storage.readThumbnail({ target })).toEqual(webp())
  })

  test("assistant retention removal also removes the photo's thumbnail", async () => {
    const { root, environment } = await localStore()
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46])
    const storage = createAssistantAttachmentStorage(
      resolveAssistantAttachmentStorage("QA", environment),
      "QA",
    )
    const target = {
      tenantId: "ten1",
      conversationId: "conv1",
      attachmentId: "att1",
      contentDigest: privateObjectDigest(jpeg),
      contentType: "image/jpeg",
      sizeBytes: jpeg.byteLength,
    }
    await storage.stage({ target, bytes: jpeg })
    await storage.writeThumbnail({ target, bytes: webp() })
    await storage.remove({ target })
    expect(
      await readdir(join(root, "assistant/attachments/ten1/conv1/att1")),
    ).toEqual([])
  })
})
