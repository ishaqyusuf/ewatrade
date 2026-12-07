import { describe, expect, test } from "bun:test"
import {
  catalogUploadDimensions,
  catalogUploadType,
  hasTransparentPixel,
  isBrowserDecodablePhoto,
  shrinkCatalogPhoto,
} from "./catalog-photo-shrink"

describe("catalog photo shrink", () => {
  test("caps the long edge at 2560 and never upscales", () => {
    expect(catalogUploadDimensions(4032, 3024)).toEqual({
      width: 2560,
      height: 1920,
    })
    expect(catalogUploadDimensions(3000, 6000)).toEqual({
      width: 1280,
      height: 2560,
    })
    expect(catalogUploadDimensions(800, 600)).toEqual({
      width: 800,
      height: 600,
    })
  })

  test("PNG stays PNG only with transparency", () => {
    expect(catalogUploadType("image/png", true)).toBe("image/png")
    expect(catalogUploadType("image/png", false)).toBe("image/jpeg")
    expect(catalogUploadType("image/webp", true)).toBe("image/webp")
    expect(catalogUploadType("image/jpeg", false)).toBe("image/jpeg")
    expect(
      hasTransparentPixel(new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 254])),
    ).toBe(true)
    expect(
      hasTransparentPixel(new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255])),
    ).toBe(false)
  })

  test("HEIC/HEIF and undecodable files are sent as they are", async () => {
    expect(isBrowserDecodablePhoto("image/heic")).toBe(false)
    expect(isBrowserDecodablePhoto("image/heif")).toBe(false)
    const heic = new Blob([new Uint8Array([1, 2, 3])], { type: "image/heic" })
    expect(await shrinkCatalogPhoto(heic)).toBe(heic)
    // No createImageBitmap under Bun: the original goes up untouched.
    const jpeg = new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" })
    expect(await shrinkCatalogPhoto(jpeg)).toBe(jpeg)
  })
})
