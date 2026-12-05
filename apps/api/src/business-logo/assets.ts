import { createHash } from "node:crypto"
import {
  type BusinessLogoAssetName,
  type BusinessLogoLayout,
  businessInitials,
  businessLogoLayoutFor,
  logoColorLuminance,
  readableOnLogoColor,
} from "@ewatrade/utils/business-logo"
import sharp, { type OutputInfo, type Sharp } from "sharp"
import { type TrueTypeFont, parseTrueType, textOutline } from "./glyph-outlines"
import { LETTERMARK_FONT_BASE64 } from "./lettermark-font"

/**
 * Turns one source image (upload, photo or AI output) into the fixed logo
 * asset set. Everything here is pure image work: no storage, no database.
 */

export type BusinessLogoImageErrorCode = "UNREADABLE" | "EMPTY" | "TOO_SMALL"

export class BusinessLogoImageError extends Error {
  constructor(readonly code: BusinessLogoImageErrorCode) {
    super(
      code === "EMPTY"
        ? "We couldn't find a logo in that image."
        : code === "TOO_SMALL"
          ? "That image is too small. Use one at least 64 pixels wide."
          : "We couldn't read that image. Use a PNG, JPG or WebP file.",
    )
    this.name = "BusinessLogoImageError"
  }
}

export type RgbaImage = { data: Buffer; width: number; height: number }

export type DerivedLogoFile = {
  name: BusinessLogoAssetName
  contentType: "image/png" | "image/x-icon"
  bytes: Buffer
  width: number
  height: number
  contentDigest: string
}

export type DerivedLogo = {
  files: DerivedLogoFile[]
  layout: BusinessLogoLayout
  width: number
  height: number
  colors: string[]
  backgroundColor: string
  /** How the square mark was made. */
  markKind: "logo" | "symbol" | "lettermark"
  /** 512px WebP of the full logo on white, for moderation. */
  moderationWebp: Buffer
}

const MAX_SOURCE_PIXELS = 40_000_000
const WORK_SIZE = 2048

const png = (image: Sharp) =>
  image.png({ compressionLevel: 9, adaptiveFiltering: true })

function rawInput(image: RgbaImage) {
  return sharp(image.data, {
    raw: { width: image.width, height: image.height, channels: 4 },
  })
}

/** Only plain raster formats reach the decoder (SVG is rasterised in the browser). */
export function isLogoRasterSignature(bytes: Uint8Array) {
  const starts = (signature: number[], offset = 0) =>
    bytes.byteLength > offset + signature.length &&
    signature.every((byte, index) => bytes[offset + index] === byte)
  return (
    starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) ||
    starts([0xff, 0xd8, 0xff]) ||
    (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8))
  )
}

/** Decode, orient, bound the size, optionally drop a plain background, trim. */
export async function prepareLogoSource(
  bytes: Uint8Array,
  options: { removeBackground: boolean },
): Promise<RgbaImage & { backgroundRemoved: boolean }> {
  if (!isLogoRasterSignature(bytes))
    throw new BusinessLogoImageError("UNREADABLE")
  let decoded: { data: Buffer; info: OutputInfo }
  try {
    decoded = await sharp(bytes, {
      limitInputPixels: MAX_SOURCE_PIXELS,
      failOn: "error",
    })
      .rotate()
      .resize(WORK_SIZE, WORK_SIZE, { fit: "inside", withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
  } catch {
    throw new BusinessLogoImageError("UNREADABLE")
  }
  const image = {
    data: decoded.data,
    width: decoded.info.width,
    height: decoded.info.height,
  }
  if (image.width < 64 && image.height < 64)
    throw new BusinessLogoImageError("TOO_SMALL")
  const backgroundRemoved = options.removeBackground
    ? removePlainBackground(image)
    : false
  return { ...trimTransparent(image), backgroundRemoved }
}

function distance(data: Buffer, offset: number, rgb: [number, number, number]) {
  const dr = (data[offset] ?? 0) - rgb[0]
  const dg = (data[offset + 1] ?? 0) - rgb[1]
  const db = (data[offset + 2] ?? 0) - rgb[2]
  return Math.sqrt(dr * dr + dg * dg + db * db)
}

function borderOffsets(width: number, height: number) {
  const offsets: number[] = []
  const stepX = Math.max(1, Math.floor(width / 400))
  const stepY = Math.max(1, Math.floor(height / 400))
  for (let x = 0; x < width; x += stepX)
    offsets.push(x * 4, ((height - 1) * width + x) * 4)
  for (let y = 0; y < height; y += stepY)
    offsets.push(y * width * 4, (y * width + width - 1) * 4)
  return offsets
}

const NEAR = 28
const FAR = 60

/**
 * Removes a plain background connected to the image edge (white paper, a
 * flat wall, a JPG's white box). Busy photo backgrounds are left alone.
 * Returns whether anything was removed. Mutates `image.data`.
 */
export function removePlainBackground(image: RgbaImage) {
  const { data, width, height } = image
  const border = borderOffsets(width, height)
  const alphaMean =
    border.reduce((sum, offset) => sum + (data[offset + 3] ?? 0), 0) /
    border.length
  if (alphaMean < 200) return false // already transparent
  const median = (channel: number) => {
    const values = border.map((offset) => data[offset + channel] ?? 0)
    values.sort((a, b) => a - b)
    return values[Math.floor(values.length / 2)] ?? 0
  }
  const background: [number, number, number] = [median(0), median(1), median(2)]
  const plain =
    border.filter((offset) => distance(data, offset, background) <= NEAR * 1.5)
      .length / border.length
  if (plain < 0.7) return false
  const visited = new Uint8Array(width * height)
  const stack = new Int32Array(width * height)
  let top = 0
  const seed = (pixel: number) => {
    if (visited[pixel]) return
    visited[pixel] = 1
    stack[top++] = pixel
  }
  for (let x = 0; x < width; x++) {
    seed(x)
    seed((height - 1) * width + x)
  }
  for (let y = 0; y < height; y++) {
    seed(y * width)
    seed(y * width + width - 1)
  }
  let removed = 0
  while (top > 0) {
    const pixel = stack[--top] ?? 0
    const offset = pixel * 4
    const d = distance(data, offset, background)
    if (d > FAR) continue
    const alpha = d <= NEAR ? 0 : Math.round(((d - NEAR) / (FAR - NEAR)) * 255)
    data[offset + 3] = Math.min(data[offset + 3] ?? 255, alpha)
    removed++
    if (d > NEAR) continue // soft edge: do not spread past the anti-aliased rim
    const x = pixel % width
    const y = (pixel - x) / width
    if (x > 0) seed(pixel - 1)
    if (x < width - 1) seed(pixel + 1)
    if (y > 0) seed(pixel - width)
    if (y < height - 1) seed(pixel + width)
  }
  return removed > 0
}

/** Crops to visible pixels with a small even margin. */
export function trimTransparent(image: RgbaImage): RgbaImage {
  const { data, width, height } = image
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if ((data[(y * width + x) * 4 + 3] ?? 0) > 16) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
  if (maxX < 0) throw new BusinessLogoImageError("EMPTY")
  const pad = Math.round(Math.max(maxX - minX, maxY - minY) * 0.02)
  const left = Math.max(0, minX - pad)
  const topEdge = Math.max(0, minY - pad)
  const right = Math.min(width - 1, maxX + pad)
  const bottom = Math.min(height - 1, maxY + pad)
  const cropWidth = right - left + 1
  const cropHeight = bottom - topEdge + 1
  const out = Buffer.alloc(cropWidth * cropHeight * 4)
  for (let y = 0; y < cropHeight; y++)
    data.copy(
      out,
      y * cropWidth * 4,
      ((topEdge + y) * width + left) * 4,
      ((topEdge + y) * width + left + cropWidth) * 4,
    )
  return { data: out, width: cropWidth, height: cropHeight }
}

const hex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`

/** Up to three dominant opaque colours, most common first. */
export function dominantColors(image: RgbaImage) {
  const { data, width, height } = image
  const step = Math.max(1, Math.floor((width * height) / 200_000))
  const buckets = new Map<
    number,
    { n: number; r: number; g: number; b: number }
  >()
  for (let pixel = 0; pixel < width * height; pixel += step) {
    const offset = pixel * 4
    if ((data[offset + 3] ?? 0) < 200) continue
    const r = data[offset] ?? 0
    const g = data[offset + 1] ?? 0
    const b = data[offset + 2] ?? 0
    if (r > 240 && g > 240 && b > 240) continue
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
    bucket.n++
    bucket.r += r
    bucket.g += g
    bucket.b += b
    buckets.set(key, bucket)
  }
  const ranked = [...buckets.values()]
    .sort((a, b) => b.n - a.n)
    .map((bucket) => [
      Math.round(bucket.r / bucket.n),
      Math.round(bucket.g / bucket.n),
      Math.round(bucket.b / bucket.n),
    ])
  const picked: number[][] = []
  for (const color of ranked) {
    if (
      picked.every(
        (other) =>
          Math.hypot(
            (color[0] ?? 0) - (other[0] ?? 0),
            (color[1] ?? 0) - (other[1] ?? 0),
            (color[2] ?? 0) - (other[2] ?? 0),
          ) > 48,
      )
    )
      picked.push(color)
    if (picked.length === 3) break
  }
  return picked.map(([r = 0, g = 0, b = 0]) => hex(r, g, b))
}

/**
 * In a wide logo, finds a symbol standing on its own at the left (icon then
 * name). Returns the crop box, or null when there is no clear symbol.
 */
export function findLeadingSymbol(image: RgbaImage) {
  const { data, width, height } = image
  const filled = new Array<boolean>(width).fill(false)
  for (let x = 0; x < width; x++)
    for (let y = 0; y < height; y++)
      if ((data[(y * width + x) * 4 + 3] ?? 0) > 32) {
        filled[x] = true
        break
      }
  const first = filled.indexOf(true)
  if (first < 0) return null
  let end = first
  while (end < width && filled[end]) end++
  let gap = end
  while (gap < width && !filled[gap]) gap++
  const symbolWidth = end - first
  if (gap - end < width * 0.025 || gap >= width) return null
  if (symbolWidth < width * 0.12 || symbolWidth > height * 1.4) return null
  let minY = height
  let maxY = -1
  for (let y = 0; y < height; y++)
    for (let x = first; x < end; x++)
      if ((data[(y * width + x) * 4 + 3] ?? 0) > 32) {
        if (y < minY) minY = y
        if (y > maxY) maxY = y
        break
      }
  if (maxY < 0) return null
  return { left: first, top: minY, width: symbolWidth, height: maxY - minY + 1 }
}

let lettermarkFont: TrueTypeFont | null = null

function font() {
  lettermarkFont ??= parseTrueType(
    Buffer.from(LETTERMARK_FONT_BASE64, "base64"),
  )
  return lettermarkFont
}

/** Initials on a solid square in the logo's main colour, drawn as paths. */
export function lettermarkSvg(input: {
  name: string
  color: string
  size: number
  rounded: boolean
}) {
  const { size } = input
  const foreground = readableOnLogoColor(input.color)
  const radius = input.rounded ? Math.round(size * 0.22) : 0
  const initials = businessInitials(input.name)
  // Two letters fill ~58% of the width; one letter is capped by height.
  const probe = textOutline(font(), initials, 100)
  const byWidth = probe.width > 0 ? (size * 0.58 * 100) / probe.width : size
  const byHeight =
    probe.capHeight > 0 ? (size * 0.42 * 100) / probe.capHeight : size
  const outline = textOutline(font(), initials, Math.min(byWidth, byHeight))
  const x = (size - outline.width) / 2
  const y = (size + outline.capHeight) / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" rx="${radius}" fill="${input.color}"/><path transform="translate(${x.toFixed(2)} ${y.toFixed(2)})" fill="${foreground}" d="${outline.d}"/></svg>`
}

export function renderLettermark(input: Parameters<typeof lettermarkSvg>[0]) {
  return png(sharp(Buffer.from(lettermarkSvg(input)))).toBuffer()
}

/** Fits artwork in a transparent (or solid) square with even padding. */
async function squareOf(
  source: Sharp,
  size: number,
  padding: number,
  background?: string,
) {
  const inner = Math.round(size * (1 - padding * 2))
  const art = await source
    .clone()
    .resize(inner, inner, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer()
  return png(
    sharp({
      create: {
        width: size,
        height: size,
        channels: 4,
        background: background ?? { r: 0, g: 0, b: 0, alpha: 0 },
      },
    }).composite([{ input: art, gravity: "centre" }]),
  ).toBuffer()
}

/** ICO container holding PNG images (supported by every current browser). */
export function encodeIco(images: { size: number; png: Buffer }[]) {
  const header = Buffer.alloc(6 + images.length * 16)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  let offset = header.length
  images.forEach((image, index) => {
    const entry = 6 + index * 16
    header.writeUInt8(image.size >= 256 ? 0 : image.size, entry)
    header.writeUInt8(image.size >= 256 ? 0 : image.size, entry + 1)
    header.writeUInt8(0, entry + 2)
    header.writeUInt8(0, entry + 3)
    header.writeUInt16LE(1, entry + 4)
    header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(image.png.length, entry + 8)
    header.writeUInt32LE(offset, entry + 12)
    offset += image.png.length
  })
  return Buffer.concat([header, ...images.map((image) => image.png)])
}

const digest = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex")

async function file(
  name: BusinessLogoAssetName,
  bytes: Buffer,
  contentType: DerivedLogoFile["contentType"] = "image/png",
): Promise<DerivedLogoFile> {
  const meta =
    contentType === "image/png"
      ? await sharp(bytes).metadata()
      : { width: 48, height: 48 }
  return {
    name,
    contentType,
    bytes,
    width: meta.width ?? 0,
    height: meta.height ?? 0,
    contentDigest: digest(bytes),
  }
}

/** The full asset set from a trimmed transparent source. */
export async function deriveLogoAssets(
  source: RgbaImage,
  input: { businessName: string; fallbackColor?: string },
): Promise<DerivedLogo> {
  const base = rawInput(source)
  const full = await png(
    base
      .clone()
      .resize(1024, 1024, { fit: "inside", withoutEnlargement: true }),
  ).toBuffer()
  const fullMeta = await sharp(full).metadata()
  const width = fullMeta.width ?? source.width
  const height = fullMeta.height ?? source.height
  const layout = businessLogoLayoutFor(width, height)
  const colors = dominantColors(source)
  const main = colors[0] ?? input.fallbackColor ?? "#151b28"
  // Light artwork needs a dark tile behind it on the home screen.
  const lightArtwork =
    colors.length > 0 &&
    colors.every((color) => logoColorLuminance(color) > 0.6)
  const backgroundColor = lightArtwork ? "#151b28" : "#ffffff"

  let markKind: DerivedLogo["markKind"] = "logo"
  let markArt = base
  if (layout === "wordmark") {
    const symbol = findLeadingSymbol(source)
    if (symbol) {
      markKind = "symbol"
      markArt = base.clone().extract(symbol)
      markArt = sharp(await markArt.png().toBuffer())
    } else markKind = "lettermark"
  }

  const lettermark = (size: number, rounded: boolean) =>
    renderLettermark({ name: input.businessName, color: main, size, rounded })
  const mark = (size: number, padding: number) =>
    markKind === "lettermark"
      ? lettermark(size, true)
      : squareOf(markArt, size, padding)

  const mark512 = await mark(512, 0.06)
  const mark192 = await mark(192, 0.06)
  const apple =
    markKind === "lettermark"
      ? await lettermark(180, false)
      : await squareOf(markArt, 180, 0.14, backgroundColor)
  const fav48 = await mark(48, 0.02)
  const fav32 = await mark(32, 0.02)
  const fav16 = await mark(16, 0)
  const ico = encodeIco([
    { size: 16, png: fav16 },
    { size: 32, png: fav32 },
    { size: 48, png: fav48 },
  ])
  const moderationWebp = await sharp(full)
    .resize(512, 512, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .webp({ quality: 85 })
    .toBuffer()

  return {
    files: [
      await file("logo.png", full),
      await file("mark-512.png", mark512),
      await file("mark-192.png", mark192),
      await file("apple-touch-icon.png", apple),
      await file("favicon-48.png", fav48),
      await file("favicon-32.png", fav32),
      await file("favicon.ico", ico, "image/x-icon"),
    ],
    layout,
    width,
    height,
    colors,
    backgroundColor,
    markKind,
    moderationWebp,
  }
}
