import { assertQaProviderAllowed } from "@ewatrade/utils/qa-provider-policy"
import { createLocalTestPrivateObjectPort } from "./local-test-object-port"
import {
  type PrivateObjectDescriptor,
  PrivateObjectStorageError,
  createPrivateObjectStorage,
} from "./object-storage"
import { createVercelPrivateObjectPort } from "./vercel-blob"

/** Each derived logo file is small; the full logo is at most 1024px PNG. */
export const BUSINESS_LOGO_FILE_MAX_BYTES = 4 * 1024 * 1024

export const BUSINESS_LOGO_FILE_TYPES = ["image/png", "image/x-icon"] as const
export type BusinessLogoFileType = (typeof BUSINESS_LOGO_FILE_TYPES)[number]

const EXTENSIONS: Record<BusinessLogoFileType, string> = {
  "image/png": "png",
  "image/x-icon": "ico",
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const ICO = [0x00, 0x00, 0x01, 0x00]

/** The declared type must match the file signature. */
export function acceptsBusinessLogoFileBytes(
  bytes: Uint8Array,
  contentType: string,
) {
  const signature =
    contentType === "image/png"
      ? PNG
      : contentType === "image/x-icon"
        ? ICO
        : null
  return (
    !!signature &&
    bytes.byteLength > signature.length &&
    signature.every((byte, index) => bytes[index] === byte)
  )
}

export type BusinessLogoFileTarget = {
  tenantId: string
  logoId: string
  /** Asset name without extension, e.g. "mark-192". */
  name: string
  contentDigest: string
  contentType: BusinessLogoFileType
  sizeBytes: number
}

function id(value: string) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(value))
    throw new PrivateObjectStorageError("INVALID_OBJECT")
  return value
}

export function businessLogoStoragePath(target: BusinessLogoFileTarget) {
  const extension = EXTENSIONS[target.contentType]
  if (
    !extension ||
    !/^[a-z0-9-]{1,40}$/.test(target.name) ||
    !/^[a-f0-9]{64}$/.test(target.contentDigest)
  )
    throw new PrivateObjectStorageError("INVALID_OBJECT")
  return `brand/logos/${id(target.tenantId)}/${id(target.logoId)}/${target.name}-${target.contentDigest}.${extension}`
}

export type BusinessLogoStorageProvider = "local_test" | "vercel_blob_private"

/**
 * Live businesses use private Blob; QA data uses the local test adapter
 * outside production, like the other private media stores.
 */
export function createBusinessLogoStorage(
  dataClassification: "LIVE" | "QA",
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  const config =
    dataClassification === "QA"
      ? {
          ...createLocalTestPrivateObjectPort<string>({ environment }),
          provider: "local_test" as const,
          mode: "test" as const,
        }
      : {
          ...createVercelPrivateObjectPort<string>({
            BLOB_STORE_ID: environment.BLOB_STORE_ID,
            BLOB_READ_WRITE_TOKEN: environment.BLOB_READ_WRITE_TOKEN,
            VERCEL_OIDC_TOKEN: environment.VERCEL_OIDC_TOKEN,
          }),
          provider: "vercel_blob_private" as const,
          mode: "live" as const,
        }
  assertQaProviderAllowed({
    adapter: config.mode,
    operation: "media_analysis",
    tenantDataClassification: dataClassification,
  })
  const objects = createPrivateObjectStorage<string>({
    port: config.port,
    configured: config.configured,
    maxBytes: BUSINESS_LOGO_FILE_MAX_BYTES,
    validateBytes: (bytes, contentType) => {
      if (!acceptsBusinessLogoFileBytes(bytes, contentType))
        throw new PrivateObjectStorageError("INTEGRITY_MISMATCH")
    },
  })
  const descriptor = (
    target: BusinessLogoFileTarget,
  ): PrivateObjectDescriptor<string> => ({
    storagePath: businessLogoStoragePath(target),
    contentDigest: target.contentDigest,
    contentType: target.contentType,
    sizeBytes: target.sizeBytes,
  })
  return {
    provider: config.provider as BusinessLogoStorageProvider,
    assertAvailable: objects.assertAvailable,
    async write(input: {
      target: BusinessLogoFileTarget
      bytes: Uint8Array
      abortSignal?: AbortSignal
    }) {
      await objects.write({
        object: descriptor(input.target),
        bytes: input.bytes,
        abortSignal: input.abortSignal,
      })
    },
    read(input: { target: BusinessLogoFileTarget; abortSignal?: AbortSignal }) {
      return objects.read({
        object: descriptor(input.target),
        abortSignal: input.abortSignal,
      })
    },
  }
}
