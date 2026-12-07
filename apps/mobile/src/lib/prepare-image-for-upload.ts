import { File } from "expo-file-system"
import { Platform } from "react-native"

/** Longest edge sent for any photo; the server derivatives top out at 1600. */
export const UPLOAD_IMAGE_MAX_EDGE = 2048
const JPEG_COMPRESS = 0.82
/** A photo within the edge and this size is sent as picked. */
const KEEP_MAX_BYTES = 2 * 1024 * 1024
const KEEP_TYPES = new Set(["image/jpeg", "image/png", "image/webp"])

export type PreparedImage = {
  uri: string
  width: number
  height: number
  mimeType: string
  sizeBytes: number
  fileName: string
  /** True when a new cache file was written; the original is untouched. */
  resized: boolean
}

type Source = {
  uri: string
  mimeType?: string | null
  fileName?: string | null
  /** Known pixel size, when the picker reported it. 0 means unknown. */
  width?: number
  height?: number
}

/** Formats that may carry transparency keep it; everything else is JPEG. */
export function uploadImageFormat(mimeType: string | null | undefined) {
  const type = mimeType?.toLowerCase()
  if (type !== "image/png" && type !== "image/webp") return "jpeg" as const
  // iOS cannot write WebP, so a transparent photo stays PNG there.
  return Platform.OS === "android" ? ("webp" as const) : ("png" as const)
}

function renamed(fileName: string | null | undefined, extension: string) {
  const base = (fileName ?? "photo").replace(/\.[^.]+$/, "") || "photo"
  return `${base}.${extension}`
}

/**
 * Shrinks a picked or captured photo before upload: long edge at most 2048 px
 * (never upscaled), re-encoded once. Glide downsamples while decoding, so the
 * full-size bitmap is never held. If the device cannot decode it, the original
 * is returned and the caller's size checks still apply.
 */
export async function prepareImageForUpload(
  source: Source,
  options: { maxEdge?: number; maxBytes?: number } = {},
): Promise<PreparedImage> {
  const maxEdge = options.maxEdge ?? UPLOAD_IMAGE_MAX_EDGE
  const original = (): PreparedImage => ({
    uri: source.uri,
    width: source.width ?? 0,
    height: source.height ?? 0,
    mimeType: source.mimeType ?? "image/jpeg",
    sizeBytes: new File(source.uri).size,
    fileName: source.fileName ?? "photo.jpg",
    resized: false,
  })
  const format = uploadImageFormat(source.mimeType)
  // Already small, in a format every upload accepts: send it untouched, so
  // it is not re-encoded for nothing (and keeps its exact bytes).
  if (
    KEEP_TYPES.has(source.mimeType?.toLowerCase() ?? "") &&
    source.width &&
    source.height &&
    Math.max(source.width, source.height) <= maxEdge
  ) {
    const kept = original()
    if (
      kept.sizeBytes <=
      Math.min(options.maxBytes ?? KEEP_MAX_BYTES, KEEP_MAX_BYTES)
    )
      return kept
  }
  try {
    const [{ Image }, { ImageManipulator, SaveFormat }] = await Promise.all([
      import("expo-image"),
      import("expo-image-manipulator"),
    ])
    const decoded = await Image.loadAsync(source.uri, {
      maxWidth: maxEdge,
      maxHeight: maxEdge,
    })
    try {
      const rendered = await ImageManipulator.manipulate(decoded).renderAsync()
      try {
        const saved = await rendered.saveAsync({
          compress: JPEG_COMPRESS,
          format:
            format === "webp"
              ? SaveFormat.WEBP
              : format === "png"
                ? SaveFormat.PNG
                : SaveFormat.JPEG,
        })
        return {
          uri: saved.uri,
          width: saved.width,
          height: saved.height,
          mimeType: `image/${format}`,
          sizeBytes: new File(saved.uri).size,
          fileName: renamed(
            source.fileName,
            format === "jpeg" ? "jpg" : format,
          ),
          resized: true,
        }
      } finally {
        rendered.release()
      }
    } finally {
      decoded.release()
    }
  } catch (error) {
    if (__DEV__) console.warn("prepareImageForUpload kept the original", error)
    return original()
  }
}
