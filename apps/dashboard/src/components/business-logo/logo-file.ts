import { resolveTenantDomain } from "@ewatrade/utils"

/** What the browser accepts before it shrinks and re-encodes the image. */
export const LOGO_PICK_MAX_BYTES = 8 * 1024 * 1024
export const LOGO_PICK_ACCEPT =
  "image/png,image/jpeg,image/webp,image/svg+xml,.svg"
/** The API's raw body cap. */
const LOGO_UPLOAD_MAX_BYTES = 4 * 1024 * 1024
const MAX_SIDE = 2048
/** Small vector files are drawn at least this large. */
const SVG_MIN_SIDE = 1024

export class LogoFileError extends Error {}

function isSvg(file: File) {
  return file.type === "image/svg+xml" || /\.svg$/i.test(file.name)
}

export function checkLogoFile(file: File) {
  if (
    !isSvg(file) &&
    !["image/png", "image/jpeg", "image/webp"].includes(file.type)
  )
    return "Use a PNG, JPG, WebP or SVG image."
  if (file.size > LOGO_PICK_MAX_BYTES) return "That image is larger than 8 MB."
  if (!file.size) return "That file is empty."
  return null
}

/** Target size: never larger than MAX_SIDE; vectors are drawn sharp. */
export function logoCanvasSize(width: number, height: number, vector: boolean) {
  const longest = Math.max(1, width, height)
  const scale = vector
    ? Math.min(MAX_SIDE, Math.max(SVG_MIN_SIDE, longest)) / longest
    : Math.min(1, MAX_SIDE / longest)
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.decoding = "async"
    image.onload = () => resolve(image)
    image.onerror = () =>
      reject(new LogoFileError("We couldn't open that image."))
    image.src = url
  })
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, type, quality),
  )
}

/**
 * Turns the picked file into a PNG (or WebP when the PNG is too big) the API
 * accepts: orientation applied, at most 2048px, SVG rasterised here.
 */
export async function prepareLogoFile(file: File): Promise<Blob> {
  const problem = checkLogoFile(file)
  if (problem) throw new LogoFileError(problem)
  const vector = isSvg(file)
  const url = URL.createObjectURL(file)
  try {
    const image = await loadImage(url)
    const naturalWidth = image.naturalWidth || (vector ? 512 : 0)
    const naturalHeight = image.naturalHeight || (vector ? 512 : 0)
    if (!naturalWidth || !naturalHeight)
      throw new LogoFileError("We couldn't open that image.")
    const size = logoCanvasSize(naturalWidth, naturalHeight, vector)
    // Small raster files that already fit go up as they are.
    if (
      !vector &&
      size.width === naturalWidth &&
      file.size <= LOGO_UPLOAD_MAX_BYTES &&
      file.type !== "image/jpeg"
    )
      return file
    const canvas = document.createElement("canvas")
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext("2d")
    if (!context) throw new LogoFileError("We couldn't open that image.")
    context.imageSmoothingQuality = "high"
    context.drawImage(image, 0, 0, size.width, size.height)
    // Photos stay JPEG-sized; logos keep transparency as PNG.
    const first =
      file.type === "image/jpeg"
        ? await toBlob(canvas, "image/jpeg", 0.92)
        : await toBlob(canvas, "image/png")
    if (first && first.size <= LOGO_UPLOAD_MAX_BYTES) return first
    const smaller = await toBlob(canvas, "image/webp", 0.9)
    if (smaller && smaller.size <= LOGO_UPLOAD_MAX_BYTES) return smaller
    throw new LogoFileError("That image is too detailed. Try a smaller one.")
  } finally {
    URL.revokeObjectURL(url)
  }
}

function tenantSlugFromHost() {
  if (typeof window === "undefined") return null
  const result = resolveTenantDomain(window.location.host, {
    platformDomain: process.env.NEXT_PUBLIC_PLATFORM_DOMAIN ?? "ewatrade.com",
  })
  return result.kind === "tenant" ? result.tenantSlug : null
}

export type UploadedLogo<T> = {
  backgroundRemoved: boolean
  logos: { variant: "original" | "cleaned"; logo: T }[]
}

export async function uploadLogoFile<T>(
  blob: Blob,
  signal?: AbortSignal,
): Promise<UploadedLogo<T>> {
  const tenantSlug = tenantSlugFromHost()
  const response = await fetch("/api/brand/logos/upload", {
    method: "POST",
    body: blob,
    signal,
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      "Content-Type": blob.type || "image/png",
      ...(tenantSlug ? { "x-tenant-slug": tenantSlug } : {}),
    },
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message =
      body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : "We couldn't upload that image. Try again."
    throw new LogoFileError(message)
  }
  return body as UploadedLogo<T>
}
