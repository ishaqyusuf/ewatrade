import type { RouterInputs } from "@ewatrade/api/trpc/routers/_app"
import { uploadCatalogPhotoDraft } from "@ewatrade/catalog/photo-client"
import type { CatalogPhotoContentType } from "@ewatrade/catalog/photo-contracts"
import * as Crypto from "expo-crypto"
import { File } from "expo-file-system"
import { getBaseUrl } from "./base-url"
import { prepareImageForUpload } from "./prepare-image-for-upload"
import { getSession } from "./session-store"
import { streamFileUpload } from "./stream-file-upload"

/**
 * A shared file is shrunk once per source, so a retry sends the same bytes
 * under the same digest as the first attempt.
 */
const sharedImages = new Map<
  string,
  Promise<{ uri: string; mimeType: string }>
>()
function preparedSharedImage(image: { uri: string; mimeType: string }) {
  let prepared = sharedImages.get(image.uri)
  if (!prepared) {
    prepared = prepareImageForUpload(image)
    sharedImages.set(image.uri, prepared)
  }
  return prepared
}

export async function uploadMobileCatalogPhoto(input: {
  image: { uri: string; mimeType: string }
  /**
   * Shrink before upload. Picked and camera drafts are shrunk when chosen;
   * a file shared from another app arrives as is.
   */
  prepare?: boolean
  clientOperationId: string
  storeId: string
  assertCurrent(): void
  createIntent(
    input: RouterInputs["catalog"]["photos"]["createIntent"],
  ): Promise<{ assetId: string; state: string }>
}) {
  const session = getSession()
  if (!session?.token || !session.profile.businessSlug)
    throw new Error("Sign in again before uploading a photo.")
  const headers = {
    "x-app-authorization": `Bearer ${session.token}`,
    "x-tenant-slug": session.profile.businessSlug,
    "x-store-id": input.storeId,
    "x-trpc-source": "mobile",
  }
  const assertCurrent = () => {
    input.assertCurrent()
    const current = getSession()
    if (
      current?.token !== session.token ||
      current.profile.businessId !== session.profile.businessId ||
      current.profile.id !== session.profile.id
    )
      throw new Error(
        "Account or business changed. Reopen this item before uploading.",
      )
  }
  const image = input.prepare
    ? await preparedSharedImage(input.image)
    : input.image
  return uploadCatalogPhotoDraft({
    ...input,
    contentType: image.mimeType,
    assertCurrent,
    // One read, for the digest only; the upload streams from the file.
    readBytes: () => new File(image.uri).bytes(),
    // Android's native digest takes a typed array; a bare ArrayBuffer fails
    // with "Cannot convert '[object ArrayBuffer]' to a Kotlin type".
    digest: async (bytes) =>
      Array.from(
        new Uint8Array(
          await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes),
        ),
        (byte) => byte.toString(16).padStart(2, "0"),
      ).join(""),
    upload: async (assetId, _bytes, contentType: CatalogPhotoContentType) => {
      const { ok, body: result } = await streamFileUpload({
        url: `${getBaseUrl()}/api/catalog/photos/${encodeURIComponent(assetId)}/upload?storeId=${encodeURIComponent(input.storeId)}`,
        uri: image.uri,
        headers: { ...headers, "Content-Type": contentType },
        timeoutMs: 90_000,
      })
      if (!ok) {
        const message =
          result &&
          typeof result === "object" &&
          "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "Photo upload failed. Your draft is unchanged."
        throw new Error(message)
      }
      if (
        !result ||
        typeof result !== "object" ||
        !("assetId" in result) ||
        typeof result.assetId !== "string" ||
        !("state" in result) ||
        typeof result.state !== "string"
      )
        throw new Error(
          "Photo upload could not be confirmed. Retry the same photo.",
        )
      return { assetId: result.assetId, state: result.state }
    },
  })
}
