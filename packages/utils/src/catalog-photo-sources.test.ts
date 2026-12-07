import { describe, expect, test } from "bun:test"
import {
  catalogPhotoSizeUrl,
  catalogPhotoSources,
  isCatalogPhotoUrl,
} from "./catalog-photo-sources"

const publicPath = "/api/catalog/public/stores/store_1/photos/asset_1"

describe("catalogPhotoSources", () => {
  test("public photo keeps the cache version and offers all three sizes", () => {
    expect(catalogPhotoSources(`${publicPath}?v=0123456789abcdef`)).toEqual({
      src: `${publicPath}?v=0123456789abcdef&variant=display`,
      srcSet: [
        `${publicPath}?v=0123456789abcdef&variant=thumbnail 320w`,
        `${publicPath}?v=0123456789abcdef&variant=card 640w`,
        `${publicPath}?v=0123456789abcdef&variant=display 1600w`,
      ].join(", "),
    })
  })

  test("caps the offered sizes and replaces an existing variant", () => {
    expect(
      catalogPhotoSources(`${publicPath}?variant=display`, { size: "card" }),
    ).toEqual({
      src: `${publicPath}?variant=card`,
      srcSet: `${publicPath}?variant=thumbnail 320w, ${publicPath}?variant=card 640w`,
    })
  })

  test("private preview keeps storeId and absolute origins stay absolute", () => {
    expect(
      catalogPhotoSizeUrl(
        "/api/catalog/photos/asset_1/preview?storeId=store_1",
        "thumbnail",
      ),
    ).toBe(
      "/api/catalog/photos/asset_1/preview?storeId=store_1&variant=thumbnail",
    )
    expect(
      catalogPhotoSizeUrl(
        "https://ewatrade.com/api/catalog/public/stores/s/photos/a?v=1",
        "card",
      ),
    ).toBe(
      "https://ewatrade.com/api/catalog/public/stores/s/photos/a?v=1&variant=card",
    )
    expect(
      isCatalogPhotoUrl(
        "/api/catalog/photos/suggested/asset_1/preview?storeId=s",
      ),
    ).toBe(true)
  })

  test("other images pass through untouched", () => {
    for (const url of [
      "/qa-photo/rice.webp",
      "data:image/svg+xml;utf8,<svg/>",
      "https://images.example.com/photo.jpg",
      "/api/catalog/photos/asset_1",
      "/api/catalog/public/stores/s/photos/a/extra",
    ]) {
      expect(catalogPhotoSources(url)).toEqual({ src: url })
      expect(catalogPhotoSizeUrl(url, "thumbnail")).toBe(url)
    }
  })
})
