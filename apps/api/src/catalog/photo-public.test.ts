import { expect, mock, test } from "bun:test"
import { OpenAPIHono } from "@hono/zod-openapi"

const display = "d".repeat(64)
const target = {
  displayDigest: display,
  storageStoreId: "store_x",
  photo: { contentDigest: "a".repeat(64), storagePath: "p" },
}
const photos = await import("@ewatrade/db/catalog-photos")
mock.module("@ewatrade/db/catalog-photos", () => ({
  ...photos,
  getCatalogPublicPhotoTarget: async () => target,
}))
mock.module("./photo-delivery", () => ({
  loadCatalogPhotoDelivery: async () => ({
    displayDigest: display,
    contentDigest: "c".repeat(64),
    sizeBytes: 3,
    width: 1,
    height: 1,
    bytes: new Uint8Array([1, 2, 3]),
  }),
}))

const { registerCatalogPublicPhotoRoutes } = await import("./photo-public")
const app = new OpenAPIHono()
registerCatalogPublicPhotoRoutes(app)
const path = "/api/catalog/public/stores/store_1/photos/asset_1"

test("a versioned photo reaches the browser as immutable, not the request-wide no-store", async () => {
  const response = await app.request(
    `${path}?v=${display.slice(0, 16)}&variant=card`,
  )
  expect(response.status).toBe(200)
  expect(response.headers.get("cache-control")).toBe(
    "public, max-age=31536000, immutable",
  )
  expect(response.headers.get("cdn-cache-control")).toBe("public, max-age=3600")
})

test("an unversioned photo revalidates and a matching ETag gets 304", async () => {
  const response = await app.request(path, {
    headers: { "If-None-Match": `"${"c".repeat(64)}"` },
  })
  expect(response.status).toBe(304)
  expect(response.headers.get("cache-control")).toBe(
    "public, max-age=0, must-revalidate",
  )
})

test("a rejected request stays no-store", async () => {
  const response = await app.request(`${path}?variant=huge`)
  expect(response.status).toBe(404)
  expect(response.headers.get("cache-control")).toBe("no-store")
})
