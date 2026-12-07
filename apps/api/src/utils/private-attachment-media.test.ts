import { describe, expect, test } from "bun:test"
import { Hono } from "hono"
import sharp from "sharp"
import {
  attachmentThumbnailResponse,
  matchesAttachmentEtag,
  parseAttachmentContentVariant,
  renderAttachmentThumbnail,
  storeAttachmentThumbnail,
} from "./private-attachment-media"

const digest = "d".repeat(64)

async function photo(format: "jpeg" | "png", orientation?: number) {
  const image = sharp({
    create: {
      width: 2000,
      height: 1000,
      channels: 3,
      background: { r: 200, g: 40, b: 40 },
    },
  })
  const encoded =
    format === "jpeg"
      ? image.jpeg({ quality: 90 }).withMetadata({
          orientation,
          exif: { IFD0: { Copyright: "secret-owner" } },
        })
      : image.png()
  return new Uint8Array(await encoded.toBuffer())
}

function fakeStorage(original: Uint8Array, stored: Uint8Array | null = null) {
  const writes: Uint8Array[] = []
  let thumbnail = stored
  return {
    writes,
    storage: {
      read: async () => original,
      readThumbnail: async () => thumbnail,
      writeThumbnail: async (input: { bytes: Uint8Array }) => {
        writes.push(input.bytes)
        thumbnail = input.bytes
      },
    },
  }
}

async function respond(
  storage: ReturnType<typeof fakeStorage>["storage"],
  contentType: string,
) {
  const app = new Hono()
  app.get("/", (context) =>
    attachmentThumbnailResponse(context, storage, {
      target: {},
      contentDigest: digest,
      contentType,
    }),
  )
  return app.request("/")
}

describe("private attachment media", () => {
  test("variant and ETag parsing", () => {
    expect(parseAttachmentContentVariant(undefined)).toBe("original")
    expect(parseAttachmentContentVariant("original")).toBe("original")
    expect(parseAttachmentContentVariant("thumbnail")).toBe("thumbnail")
    expect(parseAttachmentContentVariant("full")).toBeNull()
    expect(matchesAttachmentEtag(`"a", W/"b"`, `"b"`)).toBe(true)
    expect(matchesAttachmentEtag(`"a"`, `"b"`)).toBe(false)
    expect(matchesAttachmentEtag(undefined, `"b"`)).toBe(false)
  })

  test("renders a small auto-oriented WebP without metadata", async () => {
    const bytes = await renderAttachmentThumbnail({
      bytes: await photo("jpeg", 6),
      contentType: "image/jpeg",
    })
    expect(bytes).not.toBeNull()
    const metadata = await sharp(bytes as Uint8Array).metadata()
    expect(metadata.format).toBe("webp")
    // EXIF orientation 6 turns the 2000x1000 landscape into a portrait.
    expect(metadata.width).toBe(160)
    expect(metadata.height).toBe(320)
    expect(metadata.exif).toBeUndefined()
    expect(Buffer.from(bytes as Uint8Array).toString("latin1")).not.toContain(
      "secret-owner",
    )
    expect((bytes as Uint8Array).byteLength).toBeLessThan(20_000)
  })

  test("refuses mismatched, broken and non-photo inputs", async () => {
    const png = await photo("png")
    expect(
      await renderAttachmentThumbnail({
        bytes: png,
        contentType: "image/jpeg",
      }),
    ).toBeNull()
    expect(
      await renderAttachmentThumbnail({
        bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]),
        contentType: "image/jpeg",
      }),
    ).toBeNull()
    expect(
      await renderAttachmentThumbnail({
        bytes: png,
        contentType: "application/pdf",
      }),
    ).toBeNull()
  })

  test("serves a stored thumbnail without reading the original", async () => {
    const stored = await renderAttachmentThumbnail({
      bytes: await photo("png"),
      contentType: "image/png",
    })
    const fake = fakeStorage(new Uint8Array(), stored)
    fake.storage.read = async () => {
      throw new Error("original must not be read")
    }
    const response = await respond(fake.storage, "image/png")
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toBe("image/webp")
    expect(response.headers.get("cache-control")).toBe("private, max-age=86400")
    expect(response.headers.get("etag")).toBe(`"${digest}.t1"`)
    expect(response.headers.get("vary")).toBe("Cookie, Authorization")
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      new Uint8Array(stored as Uint8Array),
    )
  })

  test("renders a missing thumbnail on demand and persists it", async () => {
    const fake = fakeStorage(await photo("jpeg"))
    const response = await respond(fake.storage, "image/jpeg")
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toBe("image/webp")
    expect(fake.writes).toHaveLength(1)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      new Uint8Array(fake.writes[0] as Uint8Array),
    )
  })

  test("falls back to the original for revalidation when rendering fails", async () => {
    const broken = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
    const fake = fakeStorage(broken)
    const response = await respond(fake.storage, "image/jpeg")
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toBe("image/jpeg")
    expect(response.headers.get("cache-control")).toBe("private, no-cache")
    expect(response.headers.get("etag")).toBe(`"${digest}"`)
    expect(fake.writes).toHaveLength(0)
    const heic = await respond(fakeStorage(broken).storage, "image/heic")
    expect(heic.status).toBe(404)
    expect(heic.headers.get("cache-control")).toBe("private, no-store")
  })

  test("upload completion stores a thumbnail and never throws", async () => {
    const fake = fakeStorage(new Uint8Array())
    await storeAttachmentThumbnail(fake.storage, {
      target: {},
      bytes: await photo("png"),
      contentType: "image/png",
    })
    expect(fake.writes).toHaveLength(1)
    await storeAttachmentThumbnail(
      {
        writeThumbnail: async () => {
          throw new Error("storage down")
        },
      },
      { target: {}, bytes: await photo("png"), contentType: "image/png" },
    )
  })
})
