import { requireOptionalNativeModule } from "expo"
import { File } from "expo-file-system"
import * as FileSystem from "expo-file-system/legacy"
import { Platform } from "react-native"

type DownloadSaver = {
  isSupported: () => boolean
  saveToDownloads: (
    sourceUri: string,
    displayName: string,
    mimeType: string,
    folder: string,
  ) => Promise<{ folder: string; name: string; uri: string }>
}

const downloadSaver =
  requireOptionalNativeModule<DownloadSaver>("DownloadSaver")
const DOWNLOAD_FOLDER = "EwaTrade"
const RECEIPT_UTI: Record<string, string> = {
  "application/pdf": "com.adobe.pdf",
  "application/zip": "public.zip-archive",
  "image/png": "public.png",
  "image/jpeg": "public.jpeg",
  "image/webp": "org.webmproject.webp",
  "image/heic": "public.heic",
  "image/heif": "public.heif",
}

export type ReceiptFile = {
  bytes: Uint8Array
  filename: string
  mimeType: string
}

function base64(bytes: Uint8Array) {
  const parts: string[] = []
  for (let start = 0; start < bytes.length; start += 8192) {
    parts.push(String.fromCharCode(...bytes.subarray(start, start + 8192)))
  }
  return btoa(parts.join(""))
}

/** Bytes straight to an app cache file, without a base64 copy. */
function writeCacheFile(uri: string, bytes: Uint8Array) {
  new File(uri).write(bytes)
}

export async function deliverReceiptFile(
  file: ReceiptFile,
  action: "save" | "share",
  assertCurrent: () => void = () => undefined,
  /** What the file is, for the share title and messages. */
  noun = "receipt",
) {
  assertCurrent()
  if (
    action === "save" &&
    Platform.OS === "android" &&
    downloadSaver?.isSupported() &&
    FileSystem.cacheDirectory
  ) {
    // Android 10+: straight into Downloads/EwaTrade, no folder prompt.
    const directory = `${FileSystem.cacheDirectory}receipt-save-${Date.now()}/`
    await FileSystem.makeDirectoryAsync(directory, { intermediates: true })
    try {
      assertCurrent()
      const uri = `${directory}${file.filename}`
      writeCacheFile(uri, file.bytes)
      assertCurrent()
      const saved = await downloadSaver.saveToDownloads(
        uri,
        file.filename,
        file.mimeType,
        DOWNLOAD_FOLDER,
      )
      return `Saved to ${saved.folder} as ${saved.name}`
    } finally {
      await FileSystem.deleteAsync(directory, { idempotent: true }).catch(
        () => undefined,
      )
    }
  }
  if (action === "save" && Platform.OS === "android") {
    // Older Android, or a build without the native saver: ask for a folder.
    const permission =
      await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync()
    assertCurrent()
    if (!permission.granted) return "Save cancelled."
    const uri = await FileSystem.StorageAccessFramework.createFileAsync(
      permission.directoryUri,
      file.filename,
      file.mimeType,
    )
    try {
      assertCurrent()
      // The folder-picker fallback (Android 9 and older) writes through the
      // legacy API, which only takes text.
      await FileSystem.writeAsStringAsync(uri, base64(file.bytes), {
        encoding: FileSystem.EncodingType.Base64,
      })
    } catch (error) {
      // Only remove the incomplete file created by this operation.
      await FileSystem.deleteAsync(uri, { idempotent: true }).catch(
        () => undefined,
      )
      throw error
    }
    return `${noun[0]?.toUpperCase() ?? ""}${noun.slice(1)} saved to your selected folder.`
  }
  const sharing = await import("expo-sharing")
  assertCurrent()
  if (!(await sharing.isAvailableAsync()) || !FileSystem.cacheDirectory) {
    throw new Error(
      "File sharing is unavailable. Install the latest app build and try again.",
    )
  }
  assertCurrent()
  const directory = `${FileSystem.cacheDirectory}receipt-${Date.now()}-${Math.random().toString(36).slice(2)}/`
  await FileSystem.makeDirectoryAsync(directory, { intermediates: true })
  try {
    assertCurrent()
    const uri = `${directory}${file.filename}`
    writeCacheFile(uri, file.bytes)
    assertCurrent()
    await sharing.shareAsync(uri, {
      mimeType: file.mimeType,
      UTI: RECEIPT_UTI[file.mimeType],
      dialogTitle: action === "save" ? `Save ${noun}` : `Share ${noun}`,
    })
    // The share sheet reports nothing useful back, so show no notice.
    return ""
  } finally {
    await FileSystem.deleteAsync(directory, { idempotent: true }).catch(
      () => undefined,
    )
  }
}
