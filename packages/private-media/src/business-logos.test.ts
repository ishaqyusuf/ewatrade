import { describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  acceptsBusinessLogoFileBytes,
  businessLogoStoragePath,
  createBusinessLogoStorage,
} from "./business-logos"
import { privateObjectDigest } from "./object-storage"

const png = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3,
])
const digest = "a".repeat(64)

describe("business logo storage", () => {
  test("paths are tenant and logo scoped", () => {
    expect(
      businessLogoStoragePath({
        tenantId: "t1",
        logoId: "l1",
        name: "mark-192",
        contentDigest: digest,
        contentType: "image/png",
        sizeBytes: 10,
      }),
    ).toBe(`brand/logos/t1/l1/mark-192-${digest}.png`)
    expect(() =>
      businessLogoStoragePath({
        tenantId: "../t",
        logoId: "l1",
        name: "logo",
        contentDigest: digest,
        contentType: "image/png",
        sizeBytes: 10,
      }),
    ).toThrow()
  })

  test("file signatures must match the declared type", () => {
    expect(acceptsBusinessLogoFileBytes(png, "image/png")).toBe(true)
    expect(acceptsBusinessLogoFileBytes(png, "image/x-icon")).toBe(false)
    expect(
      acceptsBusinessLogoFileBytes(
        new Uint8Array([0, 0, 1, 0, 1]),
        "image/x-icon",
      ),
    ).toBe(true)
    expect(acceptsBusinessLogoFileBytes(png, "image/svg+xml")).toBe(false)
  })

  test("QA data round-trips through the local test store", async () => {
    const root = await mkdtemp(join(tmpdir(), "logo-store-"))
    try {
      const storage = createBusinessLogoStorage("QA", {
        APP_ENV: "local",
        LOCAL_PRIVATE_OBJECTS_DIR: root,
      })
      expect(storage.provider).toBe("local_test")
      const target = {
        tenantId: "t1",
        logoId: "l1",
        name: "logo",
        contentDigest: privateObjectDigest(png),
        contentType: "image/png" as const,
        sizeBytes: png.byteLength,
      }
      await storage.write({ target, bytes: png })
      expect(Array.from(await storage.read({ target }))).toEqual(
        Array.from(png),
      )
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
