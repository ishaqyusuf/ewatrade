import { expect, test } from "bun:test"
import { OpenAPIHono } from "@hono/zod-openapi"
import { isLogoRasterSignature } from "./assets"
import { registerBusinessLogoRoutes } from "./routes"

const app = new OpenAPIHono()
registerBusinessLogoRoutes(app)

test("asset requests with an unknown id or file name are 404 without a lookup", async () => {
  for (const path of [
    "/api/brand/logos/UPPER-case/logo.png",
    "/api/brand/logos/bl0123456789abcdef/../../secret",
    "/api/brand/logos/bl0123456789abcdef/logo.svg",
    "/api/brand/logos/bl0123456789abcdef/original.png",
  ]) {
    const response = await app.request(path)
    expect(response.status).toBe(404)
  }
})

test("uploads must be PNG, JPG or WebP before anything else runs", async () => {
  for (const type of ["image/svg+xml", "text/html", ""]) {
    const response = await app.request("/api/brand/logos/upload", {
      method: "POST",
      headers: type ? { "Content-Type": type } : {},
      body: "<svg/>",
    })
    expect(response.status).toBe(415)
    expect(response.headers.get("cache-control")).toBe("private, no-store")
  }
})

test("only raster signatures reach the image decoder", () => {
  const png = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0,
  ])
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
  const webp = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0,
  ])
  const svg = new TextEncoder().encode(
    "<svg xmlns='http://www.w3.org/2000/svg'/>",
  )
  expect(isLogoRasterSignature(png)).toBe(true)
  expect(isLogoRasterSignature(jpeg)).toBe(true)
  expect(isLogoRasterSignature(webp)).toBe(true)
  expect(isLogoRasterSignature(svg)).toBe(false)
})
