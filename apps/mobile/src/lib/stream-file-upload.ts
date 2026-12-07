import { File } from "expo-file-system"
import { FileSystemUploadType, createUploadTask } from "expo-file-system/legacy"
import { fetch } from "expo/fetch"

/**
 * PUTs a local file as the request body. A file:// file streams from disk
 * natively, so it is never read into JS memory; anything else (a content://
 * share) is read once. Resolves with the status and the parsed JSON body.
 */
export async function streamFileUpload(input: {
  url: string
  uri: string
  headers: Record<string, string>
  /** Hermes has no AbortSignal.timeout. */
  timeoutMs: number
}): Promise<{ ok: boolean; body: unknown }> {
  if (!input.uri.startsWith("file://")) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), input.timeoutMs)
    const response = await fetch(input.url, {
      method: "PUT",
      headers: input.headers,
      body: (await new File(input.uri).bytes()).buffer,
      signal: controller.signal,
    }).finally(() => clearTimeout(timer))
    return { ok: response.ok, body: await response.json().catch(() => null) }
  }
  const task = createUploadTask(input.url, input.uri, {
    headers: input.headers,
    httpMethod: "PUT",
    uploadType: FileSystemUploadType.BINARY_CONTENT,
  })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    void task.cancelAsync()
  }, input.timeoutMs)
  const response = await task.uploadAsync().finally(() => clearTimeout(timer))
  if (!response || timedOut) throw new Error("The upload timed out. Try again.")
  let body: unknown = null
  try {
    body = JSON.parse(response.body)
  } catch {
    // Not JSON; callers fall back to their own message.
  }
  return { ok: response.status >= 200 && response.status < 300, body }
}
