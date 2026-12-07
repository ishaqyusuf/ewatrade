import { beforeEach, expect, mock, test } from "bun:test"

let platform = "android"
let decodeFails = false
const calls: string[] = []

mock.module("react-native", () => ({
  Platform: {
    get OS() {
      return platform
    },
  },
}))
mock.module("expo-file-system", () => ({
  File: class {
    constructor(readonly uri: string) {}
    get size() {
      if (this.uri.startsWith("file:///cache/")) return 400_000
      return this.uri.includes("small") ? 500_000 : 6_000_000
    }
  },
}))
mock.module("expo-image", () => ({
  Image: {
    loadAsync: async (
      uri: string,
      options: { maxWidth: number; maxHeight: number },
    ) => {
      if (decodeFails) throw new Error("decode failed")
      calls.push(`load:${uri}:${options.maxWidth}x${options.maxHeight}`)
      return { release: () => calls.push("release:decoded") }
    },
  },
}))
mock.module("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg", PNG: "png", WEBP: "webp" },
  ImageManipulator: {
    manipulate: () => ({
      renderAsync: async () => ({
        release: () => calls.push("release:rendered"),
        saveAsync: async (options: { compress: number; format: string }) => {
          calls.push(`save:${options.format}:${options.compress}`)
          return {
            uri: `file:///cache/out.${options.format}`,
            width: 2048,
            height: 1536,
          }
        },
      }),
    }),
  },
}))
;(globalThis as { __DEV__?: boolean }).__DEV__ = false

const { prepareImageForUpload, uploadImageFormat } = await import(
  "./prepare-image-for-upload"
)

beforeEach(() => {
  platform = "android"
  decodeFails = false
  calls.length = 0
})

test("a large photo is decoded at 2048 px and saved once as JPEG", async () => {
  const prepared = await prepareImageForUpload({
    uri: "file:///picked/photo.heic",
    mimeType: "image/heic",
    fileName: "IMG_1.HEIC",
    width: 4032,
    height: 3024,
  })
  expect(prepared).toEqual({
    uri: "file:///cache/out.jpeg",
    width: 2048,
    height: 1536,
    mimeType: "image/jpeg",
    sizeBytes: 400_000,
    fileName: "IMG_1.jpg",
    resized: true,
  })
  expect(calls).toEqual([
    "load:file:///picked/photo.heic:2048x2048",
    "save:jpeg:0.82",
    "release:rendered",
    "release:decoded",
  ])
})

test("a small JPEG under 2 MB is sent untouched", async () => {
  const prepared = await prepareImageForUpload({
    uri: "file:///picked/small.jpg",
    mimeType: "image/jpeg",
    width: 1200,
    height: 900,
  })
  expect(prepared.resized).toBe(false)
  expect(prepared.uri).toBe("file:///picked/small.jpg")
  expect(calls).toEqual([])
})

test("a small PNG is sent untouched, keeping its exact bytes", async () => {
  const prepared = await prepareImageForUpload({
    uri: "file:///cache/small.png",
    mimeType: "image/png",
    width: 64,
    height: 64,
  })
  expect(prepared).toMatchObject({
    uri: "file:///cache/small.png",
    mimeType: "image/png",
    resized: false,
  })
  expect(calls).toEqual([])
})

test("a small JPEG over 2 MB is re-encoded", async () => {
  const prepared = await prepareImageForUpload({
    uri: "file:///picked/heavy.jpg",
    mimeType: "image/jpeg",
    width: 1800,
    height: 1200,
  })
  expect(prepared.resized).toBe(true)
})

test("a small JPEG over the byte limit is re-encoded", async () => {
  const prepared = await prepareImageForUpload(
    {
      uri: "file:///picked/sharp.jpg",
      mimeType: "image/jpeg",
      width: 1200,
      height: 900,
    },
    { maxBytes: 4 * 1024 * 1024 },
  )
  expect(prepared.resized).toBe(true)
})

test("transparent formats keep transparency", () => {
  expect(uploadImageFormat("image/png")).toBe("webp")
  expect(uploadImageFormat("image/heic")).toBe("jpeg")
  platform = "ios"
  expect(uploadImageFormat("image/webp")).toBe("png")
})

test("an image the device cannot decode is returned as picked", async () => {
  decodeFails = true
  const prepared = await prepareImageForUpload({
    uri: "file:///picked/odd.jpg",
    mimeType: "image/jpeg",
  })
  expect(prepared).toMatchObject({
    uri: "file:///picked/odd.jpg",
    resized: false,
    sizeBytes: 6_000_000,
  })
})
