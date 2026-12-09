import { beforeEach, expect, mock, test } from "bun:test"
import { createHash } from "node:crypto"

const files = new Map<string, Uint8Array>()
const events: string[] = []
let wholeReads = 0

mock.module("expo-file-system", () => ({
  File: class {
    constructor(readonly uri: string) {}
    private get data() {
      const data = files.get(this.uri)
      if (!data) throw new Error(`missing ${this.uri}`)
      return data
    }
    get size() {
      return this.data.byteLength
    }
    async bytes() {
      wholeReads += 1
      return this.data.slice()
    }
    open() {
      const data = this.data
      let offset = 0
      return {
        readBytes(length: number) {
          const chunk = data.slice(offset, offset + length)
          offset += chunk.byteLength
          return chunk
        },
        close: () => events.push("close"),
      }
    }
  },
}))
mock.module("expo-file-system/legacy", () => ({
  FileSystemUploadType: { BINARY_CONTENT: 0 },
  createUploadTask: (
    url: string,
    uri: string,
    options: { headers: Record<string, string>; httpMethod: string },
  ) => ({
    uploadAsync: async () => {
      events.push(
        `stream:${options.httpMethod}:${url}:${uri}:${options.headers["Content-Type"]}`,
      )
      return { status: 200, body: "{}" }
    },
    cancelAsync: async () => undefined,
  }),
}))
mock.module("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  digest: async (_algorithm: string, data: Uint8Array) =>
    createHash("sha256").update(data).digest().buffer,
}))
mock.module("@vercel/blob/client", () => ({
  put: async () => events.push("put"),
  createMultipartUploader: async () => ({
    uploadPart: async (partNumber: number, body: ArrayBuffer) => {
      events.push(`part:${partNumber}:${body.byteLength}`)
      return { etag: `e${partNumber}`, partNumber }
    },
    complete: async (parts: { partNumber: number }[]) =>
      events.push(`complete:${parts.map((part) => part.partNumber).join(",")}`),
  }),
}))
mock.module("expo/fetch", () => ({ fetch: async () => ({ ok: true }) }))
mock.module("./base-url", () => ({ getBaseUrl: () => "http://api.test" }))
mock.module("./session-store", () => ({
  getSession: () => ({
    token: "t",
    profile: { businessSlug: "shop", storeId: "s1" },
  }),
}))

const {
  digestOrderAttachmentFile,
  readOrderAttachmentFile,
  uploadOrderAttachment,
  uploadOrderAttachmentDirect,
} = await import("./order-attachment-upload")

const MB = 1024 * 1024
function fileOf(uri: string, size: number) {
  const data = new Uint8Array(size)
  for (let i = 0; i < size; i += 1) data[i] = (i * 31) % 251
  files.set(uri, data)
  return createHash("sha256").update(data).digest("hex")
}

beforeEach(() => {
  events.length = 0
  wholeReads = 0
})

test("a photo is hashed natively in one read", async () => {
  const expected = fileOf("file:///photo.jpg", 2 * MB)
  expect(await digestOrderAttachmentFile("file:///photo.jpg")).toEqual({
    contentDigest: expected,
    sizeBytes: 2 * MB,
  })
  expect(wholeReads).toBe(1)
})

test("a video is hashed natively in one read too", async () => {
  const expected = fileOf("file:///video.mp4", 13 * MB + 123)
  expect(await digestOrderAttachmentFile("file:///video.mp4")).toEqual({
    contentDigest: expected,
    sizeBytes: 13 * MB + 123,
  })
  expect(wholeReads).toBe(1)
})

test("an order post never reads a video into memory", async () => {
  fileOf("file:///video.mp4", 60 * MB)
  expect(
    await readOrderAttachmentFile("file:///video.mp4", "video/quicktime"),
  ).toEqual({ sizeBytes: 60 * MB })
  expect(wholeReads).toBe(0)
})

test("an order post still hashes photos and PDFs", async () => {
  const expected = fileOf("file:///receipt.pdf", 3 * MB)
  expect(
    await readOrderAttachmentFile("file:///receipt.pdf", "application/pdf"),
  ).toEqual({ contentDigest: expected, sizeBytes: 3 * MB })
  expect(wholeReads).toBe(1)
})

test("an API upload streams the file from disk", async () => {
  fileOf("file:///video.mp4", 1000)
  await uploadOrderAttachment({
    contentType: "video/mp4",
    path: "/api/orders/attachments/a1/upload",
    uri: "file:///video.mp4",
  })
  expect(events).toEqual([
    "stream:PUT:http://api.test/api/orders/attachments/a1/upload:file:///video.mp4:video/mp4",
  ])
  expect(wholeReads).toBe(0)
})

test("a large direct upload sends 8 MB parts one at a time", async () => {
  fileOf("file:///video.mp4", 20 * MB)
  const progress: number[] = []
  await uploadOrderAttachmentDirect({
    clientToken: "token",
    contentType: "video/mp4",
    onProgress: (value) => progress.push(Math.round(value)),
    pathname: "orders/video.mp4",
    uri: "file:///video.mp4",
  })
  expect(events).toEqual([
    `part:1:${8 * MB}`,
    `part:2:${8 * MB}`,
    `part:3:${4 * MB}`,
    "close",
    "complete:1,2,3",
  ])
  expect(progress).toEqual([40, 80, 100])
  expect(wholeReads).toBe(0)
})

test("a small direct upload is one put", async () => {
  fileOf("file:///photo.jpg", MB)
  await uploadOrderAttachmentDirect({
    clientToken: "token",
    contentType: "image/jpeg",
    onProgress: () => undefined,
    pathname: "orders/photo.jpg",
    uri: "file:///photo.jpg",
  })
  expect(events).toEqual(["put"])
})
