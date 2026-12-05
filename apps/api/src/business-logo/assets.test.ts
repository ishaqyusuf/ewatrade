import { describe, expect, test } from "bun:test"
import sharp from "sharp"
import {
  BusinessLogoImageError,
  deriveLogoAssets,
  encodeIco,
  prepareLogoSource,
} from "./assets"

const svg = (width: number, height: number, body: string, bg = "#ffffff") =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${bg}"/>${body}</svg>`,
    ),
  )

const alphaAt = async (bytes: Buffer, x: number, y: number) => {
  const { data, info } = await sharp(bytes)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return data[(y * info.width + x) * 4 + 3]
}

describe("business logo assets", () => {
  test("a square logo on white loses its background and gets every file", async () => {
    const jpg = await svg(
      600,
      600,
      '<circle cx="300" cy="300" r="200" fill="#2f6b3a"/>',
    )
      .jpeg()
      .toBuffer()
    const source = await prepareLogoSource(jpg, { removeBackground: true })
    expect(source.backgroundRemoved).toBe(true)
    expect(source.width).toBeLessThan(450)
    const logo = await deriveLogoAssets(source, {
      businessName: "Jawdah Farms",
    })
    expect(logo.layout).toBe("mark")
    expect(logo.markKind).toBe("logo")
    expect(logo.files.map((f) => f.name)).toEqual([
      "logo.png",
      "mark-512.png",
      "mark-192.png",
      "apple-touch-icon.png",
      "favicon-48.png",
      "favicon-32.png",
      "favicon.ico",
    ])
    const byName = Object.fromEntries(logo.files.map((f) => [f.name, f]))
    expect(byName["mark-192.png"]?.width).toBe(192)
    expect(byName["apple-touch-icon.png"]?.width).toBe(180)
    expect(byName["favicon-32.png"]?.height).toBe(32)
    expect(
      await alphaAt(byName["logo.png"]?.bytes ?? Buffer.alloc(0), 0, 0),
    ).toBe(0)
    // Apple icons must be opaque.
    expect(
      await alphaAt(
        byName["apple-touch-icon.png"]?.bytes ?? Buffer.alloc(0),
        0,
        0,
      ),
    ).toBe(255)
    expect(logo.colors[0]).toMatch(/^#[0-9a-f]{6}$/)
    expect(logo.backgroundColor).toBe("#ffffff")
    for (const f of logo.files)
      expect(f.contentDigest).toMatch(/^[a-f0-9]{64}$/)
  })

  test("a wide logo uses its leading symbol as the square mark", async () => {
    const image = await svg(
      1200,
      300,
      '<circle cx="150" cy="150" r="110" fill="#a8481f"/><rect x="340" y="110" width="800" height="80" fill="#a8481f"/>',
    )
      .png()
      .toBuffer()
    const source = await prepareLogoSource(image, { removeBackground: true })
    const logo = await deriveLogoAssets(source, { businessName: "Harvest Co" })
    expect(logo.layout).toBe("wordmark")
    expect(logo.markKind).toBe("symbol")
  })

  test("a wide name-only logo gets an initials tab icon", async () => {
    const image = await svg(
      1200,
      300,
      '<rect x="60" y="110" width="1080" height="80" fill="#1f4fd1"/>',
    )
      .png()
      .toBuffer()
    const source = await prepareLogoSource(image, { removeBackground: true })
    const logo = await deriveLogoAssets(source, {
      businessName: "Signal Phones",
    })
    expect(logo.markKind).toBe("lettermark")
    const mark = logo.files.find((f) => f.name === "mark-192.png")
    if (!mark) throw new Error("mark-192.png missing")
    const { data } = await sharp(mark.bytes)
      .raw()
      .toBuffer({ resolveWithObject: true })
    // Centre-left of the tile is the brand colour.
    const offset = (96 * 192 + 20) * 4
    expect([data[offset], data[offset + 1], data[offset + 2]]).toEqual([
      31, 79, 209,
    ])
  })

  test("busy backgrounds are kept", async () => {
    const noise = Buffer.alloc(200 * 200 * 3)
    for (let i = 0; i < noise.length; i++) noise[i] = (i * 7919) % 256
    const photo = await sharp(noise, {
      raw: { width: 200, height: 200, channels: 3 },
    })
      .png()
      .toBuffer()
    const source = await prepareLogoSource(photo, { removeBackground: true })
    expect(source.backgroundRemoved).toBe(false)
  })

  test("unreadable and tiny images are refused", async () => {
    await expect(
      prepareLogoSource(new Uint8Array([1, 2, 3]), { removeBackground: true }),
    ).rejects.toBeInstanceOf(BusinessLogoImageError)
    const tiny = await svg(20, 20, "").png().toBuffer()
    await expect(
      prepareLogoSource(tiny, { removeBackground: false }),
    ).rejects.toThrow("too small")
  })

  test("ICO directory points at each PNG", () => {
    const a = Buffer.from([1, 2, 3])
    const b = Buffer.from([4, 5])
    const ico = encodeIco([
      { size: 16, png: a },
      { size: 32, png: b },
    ])
    expect(ico.readUInt16LE(2)).toBe(1)
    expect(ico.readUInt16LE(4)).toBe(2)
    expect(ico.readUInt8(6)).toBe(16)
    expect(ico.readUInt32LE(6 + 8)).toBe(3)
    expect(ico.readUInt32LE(6 + 12)).toBe(38)
    expect(ico.readUInt32LE(22 + 12)).toBe(41)
    expect(ico.subarray(38)).toEqual(Buffer.concat([a, b]))
  })
})

describe("lettermark", () => {
  test("draws initials from font outlines, including accented names", async () => {
    const { lettermarkSvg } = await import("./assets")
    const svg = lettermarkSvg({
      name: "Ẹwá Foods",
      color: "#2f6b3a",
      size: 192,
      rounded: true,
    })
    const path = /d="([^"]*)"/.exec(svg)?.[1] ?? ""
    // Two glyphs, each with at least one closed contour.
    expect((path.match(/Z/g) ?? []).length).toBeGreaterThanOrEqual(2)
    expect(svg).toContain('fill="#ffffff"')
    expect(
      lettermarkSvg({
        name: "Sun",
        color: "#f2c14e",
        size: 48,
        rounded: false,
      }),
    ).toContain('fill="#151b28"')
  })
})
