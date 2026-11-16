import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from "node:crypto"
import { z } from "zod"

/**
 * Connected business banking credential vault (KBP-04, CBP-03).
 *
 * Merchant provider credentials are sealed with AES-256-GCM under
 * CONNECTED_BANKING_VAULT_KEY (base64, 32 bytes) identified by
 * CONNECTED_BANKING_VAULT_KEY_ID. Retired keys stay decrypt-only in
 * CONNECTED_BANKING_VAULT_DECRYPTION_KEYS (JSON map of key id to base64 key).
 * The AAD binds tenant, provider, environment, connection id, connection
 * version and key id, so an envelope cannot be replayed onto another business,
 * connection or replacement. Source fingerprints use the separate,
 * non-rotating CONNECTED_BANKING_FINGERPRINT_KEY.
 *
 * Local/dev/test runtimes without configured keys use a deterministic local
 * key (communications credential precedent). Preview and production never do:
 * they fail closed until the keys are configured.
 *
 * Only the connected banking query module may call these functions: it seals
 * at connect/replace and opens immediately before a provider call.
 */

const LOCAL_KEY_ID = "local-dev"
const text = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .regex(/^[^\s]+$/, "Remove spaces from this value.")

export const kudaCredentialsSchema = z
  .object({
    provider: z.literal("KUDA"),
    email: z.string().trim().toLowerCase().email().max(254),
    apiKey: text(8, 512),
    /** Not secret; Kuda transfers need it and no key-only read returns it. */
    mainAccountNumber: z
      .string()
      .trim()
      .regex(/^\d{10}$/, "Enter the 10-digit Kuda Business account number."),
  })
  .strict()
export const monnifyCredentialsSchema = z
  .object({
    provider: z.literal("MONNIFY"),
    apiKey: text(8, 256),
    secretKey: text(8, 256),
    contractCode: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{4,64}$/),
    walletAccountNumber: z
      .string()
      .trim()
      .regex(/^\d{10}$/, "Enter the 10-digit wallet account number."),
  })
  .strict()
export const connectedBankingCredentialsSchema = z.discriminatedUnion(
  "provider",
  [kudaCredentialsSchema, monnifyCredentialsSchema],
)
export type ConnectedBankingVaultCredentials = z.output<
  typeof connectedBankingCredentialsSchema
>

const id = z.string().min(1).max(160)
const bindingSchema = z
  .object({
    tenantId: id,
    provider: z.enum(["KUDA", "MONNIFY"]),
    environment: z.enum(["TEST", "LIVE"]),
    connectionId: id,
    connectionVersion: z.number().int().min(1),
  })
  .strict()
export type ConnectedBankingVaultBinding = z.infer<typeof bindingSchema>

class VaultError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ConnectedBankingVaultError"
  }
}

/** Preview and production must configure real keys; only local work may fall back. */
export function connectedBankingVaultAllowsLocalKey(
  config: NodeJS.ProcessEnv = process.env,
) {
  if (
    config.NODE_ENV === "production" ||
    config.APP_ENV === "production" ||
    config.APP_ENV === "preview" ||
    config.VERCEL_ENV === "production" ||
    config.VERCEL_ENV === "preview"
  )
    return false
  return (
    config.APP_ENV === "local" ||
    config.APP_ENV === "dev" ||
    (config.NODE_ENV === "test" && !config.APP_ENV)
  )
}

function decodeKey(encoded: string | undefined, label: string) {
  if (!encoded || !/^[A-Za-z0-9+/]{43}=$/.test(encoded))
    throw new VaultError(`${label} is not configured.`)
  const value = Buffer.from(encoded, "base64")
  if (value.length !== 32 || value.toString("base64") !== encoded)
    throw new VaultError(`${label} must contain 32 bytes.`)
  return value
}
const validKeyId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9._-]{1,64}$/.test(value)
const localKey = (purpose: string) =>
  createHash("sha256")
    .update(`ewatrade-local-connected-banking:${purpose}`)
    .digest()

function activeKey(config: NodeJS.ProcessEnv) {
  const encoded = config.CONNECTED_BANKING_VAULT_KEY?.trim()
  const keyId = config.CONNECTED_BANKING_VAULT_KEY_ID?.trim()
  if (!encoded && !keyId && connectedBankingVaultAllowsLocalKey(config))
    return { keyId: LOCAL_KEY_ID, key: localKey("vault") }
  if (!validKeyId(keyId) || keyId === LOCAL_KEY_ID)
    throw new VaultError(
      "Connected banking vault key identifier is not configured.",
    )
  return { keyId, key: decodeKey(encoded, "Connected banking vault key") }
}

function retiredKeys(config: NodeJS.ProcessEnv, activeKeyId: string) {
  const retired = new Map<string, Buffer>()
  const encoded = config.CONNECTED_BANKING_VAULT_DECRYPTION_KEYS?.trim()
  if (!encoded) return retired
  if (encoded.length > 16_384)
    throw new VaultError("Connected banking vault keyring is invalid.")
  let ring: unknown
  try {
    ring = JSON.parse(encoded)
  } catch {
    throw new VaultError("Connected banking vault keyring is invalid.")
  }
  if (
    !ring ||
    typeof ring !== "object" ||
    Array.isArray(ring) ||
    Object.keys(ring).length > 16
  )
    throw new VaultError("Connected banking vault keyring is invalid.")
  for (const [ringId, ringKey] of Object.entries(ring)) {
    if (
      !validKeyId(ringId) ||
      ringId === activeKeyId ||
      ringId === LOCAL_KEY_ID ||
      typeof ringKey !== "string"
    )
      throw new VaultError("Connected banking vault keyring is invalid.")
    retired.set(
      ringId,
      decodeKey(ringKey, "Connected banking retired vault key"),
    )
  }
  return retired
}

function decryptionKey(keyId: string, config: NodeJS.ProcessEnv) {
  const active = activeKey(config)
  if (!validKeyId(keyId))
    throw new VaultError("Connected banking vault key version is unavailable.")
  const selected =
    keyId === active.keyId
      ? active.key
      : retiredKeys(config, active.keyId).get(keyId)
  if (!selected)
    throw new VaultError("Connected banking vault key version is unavailable.")
  return selected
}

function fingerprintKey(config: NodeJS.ProcessEnv) {
  const encoded = config.CONNECTED_BANKING_FINGERPRINT_KEY?.trim()
  if (!encoded && connectedBankingVaultAllowsLocalKey(config))
    return localKey("fingerprint")
  return decodeKey(encoded, "Connected banking fingerprint key")
}

/** Startup/readiness check; throws a configuration error without key material. */
export function assertConnectedBankingVaultConfigured(
  config: NodeJS.ProcessEnv = process.env,
) {
  const active = activeKey(config)
  retiredKeys(config, active.keyId)
  fingerprintKey(config)
  return { keyId: active.keyId }
}

function aad(binding: ConnectedBankingVaultBinding, keyId: string) {
  const value = bindingSchema.parse(binding)
  return Buffer.from(
    `ewatrade:connected-banking:v1:${keyId}:${JSON.stringify([
      value.tenantId,
      value.provider,
      value.environment,
      value.connectionId,
      value.connectionVersion,
    ])}`,
  )
}

function sealVaultValue(
  value: unknown,
  additionalData: (keyId: string) => Buffer,
  config: NodeJS.ProcessEnv,
) {
  const active = activeKey(config)
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", active.key, iv)
  cipher.setAAD(additionalData(active.keyId))
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ])
  return {
    keyId: active.keyId,
    envelope: [
      "v1",
      iv.toString("base64url"),
      cipher.getAuthTag().toString("base64url"),
      encrypted.toString("base64url"),
    ].join("."),
  }
}

export function sealConnectedBankingCredentials(
  credentials: ConnectedBankingVaultCredentials,
  binding: ConnectedBankingVaultBinding,
  config: NodeJS.ProcessEnv = process.env,
) {
  const value = connectedBankingCredentialsSchema.parse(credentials)
  if (value.provider !== binding.provider)
    throw new VaultError("Credentials do not match the connection provider.")
  return sealVaultValue(value, (keyId) => aad(binding, keyId), config)
}

function openVaultValue(
  envelope: string,
  keyId: string,
  additionalData: Buffer,
  config: NodeJS.ProcessEnv,
): unknown {
  if (envelope.length > 8_192) throw Error()
  const parts = envelope.split(".")
  if (parts.length !== 4 || parts[0] !== "v1") throw Error()
  const [iv, tag, body] = parts.slice(1).map((part) => {
    if (!/^[A-Za-z0-9_-]+$/.test(part)) throw Error()
    const bytes = Buffer.from(part, "base64url")
    if (bytes.toString("base64url") !== part) throw Error()
    return bytes
  })
  if (!iv || !tag || !body || iv.length !== 12 || tag.length !== 16)
    throw Error()
  const decipher = createDecipheriv(
    "aes-256-gcm",
    decryptionKey(keyId, config),
    iv,
  )
  decipher.setAAD(additionalData)
  decipher.setAuthTag(tag)
  return JSON.parse(
    Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8"),
  )
}

/** Narrow read path: the caller has already checked tenant, status and version. */
export function openConnectedBankingCredentials(
  envelope: string,
  keyId: string,
  binding: ConnectedBankingVaultBinding,
  config: NodeJS.ProcessEnv = process.env,
): ConnectedBankingVaultCredentials {
  try {
    const value = connectedBankingCredentialsSchema.parse(
      openVaultValue(envelope, keyId, aad(binding, keyId), config),
    )
    if (value.provider !== binding.provider) throw Error()
    return value
  } catch {
    throw new VaultError("Connected banking credentials are unavailable.")
  }
}

const payoutDestinationSchema = z
  .object({
    accountNumber: z.string().regex(/^\d{10}$/),
    lookupReference: z.string().min(1).max(256).nullable(),
    narration: z.string().min(1).max(80),
  })
  .strict()
type PayoutDestination = z.infer<typeof payoutDestinationSchema>
type PayoutBinding = { tenantId: string; id: string; connectionVersion: number }

function payoutAad(binding: PayoutBinding, keyId: string) {
  return Buffer.from(
    JSON.stringify([
      "ewatrade:connected-bank-payout-destination:v1",
      keyId,
      binding.tenantId,
      binding.id,
      binding.connectionVersion,
    ]),
  )
}

export function sealConnectedPayoutDestination(
  destination: PayoutDestination,
  binding: PayoutBinding,
  config = process.env,
) {
  return sealVaultValue(
    payoutDestinationSchema.parse(destination),
    (keyId) => payoutAad(binding, keyId),
    config,
  )
}

export function openConnectedPayoutDestination(
  envelope: string,
  keyId: string,
  binding: PayoutBinding,
  config = process.env,
) {
  return payoutDestinationSchema.parse(
    openVaultValue(envelope, keyId, payoutAad(binding, keyId), config),
  )
}

export function connectedPayoutRequestFingerprint(
  fields: readonly string[],
  config = process.env,
) {
  return createHmac("sha256", fingerprintKey(config))
    .update(
      JSON.stringify(["ewatrade:connected-bank-payout-request:v1", fields]),
    )
    .digest("hex")
}

/** Stable, keyed identity of a provider source; never stores the raw id. */
export function connectedBankingSourceFingerprint(
  source: {
    provider: "KUDA" | "MONNIFY"
    environment: "TEST" | "LIVE"
    providerSourceId: string
  },
  config: NodeJS.ProcessEnv = process.env,
) {
  const providerSourceId = source.providerSourceId.trim()
  if (!providerSourceId || providerSourceId.length > 256)
    throw new VaultError("The provider source identity is invalid.")
  return createHmac("sha256", fingerprintKey(config))
    .update(
      JSON.stringify([
        "ewatrade:connected-banking-source:v1",
        source.provider,
        source.environment,
        providerSourceId,
      ]),
    )
    .digest("hex")
}
