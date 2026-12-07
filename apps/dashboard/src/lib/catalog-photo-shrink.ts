/**
 * Shrinks a catalog photo in the browser before upload: long edge at most
 * 2560 px (never upscaled), re-encoded at quality 0.85. JPEG and WebP keep their
 * type; PNG stays PNG only when it has transparency, otherwise becomes JPEG.
 * HEIC/HEIF (browsers can't decode them) and anything that fails to decode are
 * sent as they are, and so is the original whenever the result isn't smaller.
 * Pixels are drawn already rotated by their EXIF orientation, and re-encoding
 * drops the metadata (including location).
 */
export const CATALOG_UPLOAD_MAX_EDGE = 2560
export const CATALOG_UPLOAD_QUALITY = 0.85

const DECODABLE = ["image/jpeg", "image/png", "image/webp"] as const
type DecodableType = (typeof DECODABLE)[number]

export function isBrowserDecodablePhoto(type: string): type is DecodableType {
  return DECODABLE.some((entry) => entry === type)
}

/** Output size: the long edge capped at `maxEdge`, never enlarged. */
export function catalogUploadDimensions(
  width: number,
  height: number,
  maxEdge = CATALOG_UPLOAD_MAX_EDGE,
) {
  const scale = Math.min(1, maxEdge / Math.max(width, height, 1))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/** The type to encode as: PNG only while it needs its alpha channel. */
export function catalogUploadType(
  type: DecodableType,
  hasTransparency: boolean,
): DecodableType {
  if (type === "image/png") return hasTransparency ? "image/png" : "image/jpeg"
  return type
}

/** Any pixel below full opacity (RGBA bytes). */
export function hasTransparentPixel(rgba: Uint8ClampedArray) {
  for (let index = 3; index < rgba.length; index += 4)
    if ((rgba[index] ?? 255) < 255) return true
  return false
}

type Canvas2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D

function drawingSurface(width: number, height: number) {
  if (typeof OffscreenCanvas === "function") {
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext("2d")
    if (!context) return null
    return {
      context: context as Canvas2D,
      encode: (type: string, quality: number) =>
        canvas.convertToBlob({ type, quality }),
    }
  }
  if (typeof document === "undefined") return null
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext("2d")
  if (!context) return null
  return {
    context: context as Canvas2D,
    encode: (type: string, quality: number) =>
      new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, type, quality),
      ),
  }
}

export async function shrinkCatalogPhoto(file: Blob): Promise<Blob> {
  if (
    !isBrowserDecodablePhoto(file.type) ||
    typeof createImageBitmap !== "function"
  )
    return file
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
  } catch {
    return file
  }
  try {
    const { width, height } = catalogUploadDimensions(
      bitmap.width,
      bitmap.height,
    )
    const surface = drawingSurface(width, height)
    if (!surface) return file
    surface.context.drawImage(bitmap, 0, 0, width, height)
    const type = catalogUploadType(
      file.type,
      file.type === "image/png" &&
        hasTransparentPixel(
          surface.context.getImageData(0, 0, width, height).data,
        ),
    )
    const shrunk = await surface.encode(type, CATALOG_UPLOAD_QUALITY)
    // A browser that can't encode the type falls back to PNG: keep the original.
    if (!shrunk || shrunk.type !== type || shrunk.size >= file.size) return file
    return shrunk
  } catch {
    return file
  } finally {
    bitmap.close()
  }
}
