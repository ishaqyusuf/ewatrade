import { readFileSync } from "node:fs"
import path from "node:path"

export function assertProductionApiDeployMode(target) {
  if (target !== "production") {
    throw new Error("API_DEPLOY_PREVIEW_REQUIRES_ISOLATED_PROFILE")
  }
}

export function assertApiDeployTarget(
  rootDir,
  expectedProject,
  expectedProjectId,
  expectedOrgId,
) {
  if (!expectedProjectId || !expectedOrgId) {
    throw new Error("API_DEPLOY_EXPECTED_ID_MISSING")
  }
  let link
  try {
    link = JSON.parse(
      readFileSync(path.join(rootDir, ".vercel", "project.json"), "utf8"),
    )
  } catch {
    throw new Error("API_DEPLOY_PROJECT_LINK_MISSING")
  }

  if (
    link?.projectName !== expectedProject ||
    link?.projectId !== expectedProjectId ||
    link?.orgId !== expectedOrgId
  ) {
    throw new Error("API_DEPLOY_TARGET_MISMATCH")
  }

  return { projectId: link.projectId, orgId: link.orgId }
}

export const REQUIRED_PRODUCTION_API_ENV_KEYS = Object.freeze([
  "EWATRADE_DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "APP_ENV",
  "DEV_PROFILE",
  "API_URL",
  "NEXT_PUBLIC_API_URL",
  "BETTER_AUTH_URL",
  "BETTER_AUTH_PRODUCTION_URL",
  "ALLOWED_API_ORIGINS",
  "BETTER_AUTH_TRUSTED_ORIGINS",
  "PLATFORM_DOMAIN",
  "NEXT_PUBLIC_PLATFORM_DOMAIN",
  "STORE_BILLING_ENABLED",
  "PRESCRIPTION_COMMERCE_LAUNCH_APPROVED",
  "ACCOUNT_PRIVACY_PROCESSING_ENABLED",
  "ACCOUNT_PRIVACY_COMPLETION_ENABLED",
  "SENTRY_DISABLE_AUTO_UPLOAD",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "EMAIL_DELIVERY_MODE",
])

const productionSecrets = new Set([
  "EWATRADE_DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "RESEND_API_KEY",
  "PLAY_PUBLISHER_SERVICE_ACCOUNT_JSON",
  "PLAY_REFUND_REVIEW_ENCRYPTION_KEY",
  "PLAY_REFUND_REVIEW_DECRYPTION_KEYS",
  "CONNECTED_BANKING_VAULT_KEY",
  "CONNECTED_BANKING_VAULT_DECRYPTION_KEYS",
  "CONNECTED_BANKING_FINGERPRINT_KEY",
  "CONNECTED_BANKING_KUDA_WEBHOOKS",
])

export function readProductionApiSharedEnvironmentInventory(
  readPage,
  projectId,
) {
  const unavailable = () =>
    new Error("API_DEPLOY_SHARED_ENV_INVENTORY_UNAVAILABLE")
  if (!projectId) throw unavailable()
  const data = []
  const seen = new Set()
  let cursor
  for (let page = 0; page < 100; page++) {
    const query = new URLSearchParams({ projectId })
    if (cursor !== undefined) query.set("until", String(cursor))
    const response = readPage(`/v1/env?${query}`)
    if (
      !Array.isArray(response?.data) ||
      !response.pagination ||
      !Object.hasOwn(response.pagination, "next")
    )
      throw unavailable()
    data.push(...response.data)
    const next = response.pagination?.next
    if (next == null) return { data, pagination: { next: null } }
    if (
      !Number.isSafeInteger(next) ||
      next <= 0 ||
      seen.has(next) ||
      (cursor !== undefined && next >= cursor)
    )
      throw unavailable()
    seen.add(next)
    cursor = next
  }
  throw unavailable()
}

export function assertProductionApiProjectEnvironment(
  response,
  sharedInventory,
  projectId,
) {
  if (!response || !Array.isArray(response.envs))
    throw new Error("API_DEPLOY_PRODUCTION_ENV_INVENTORY_UNAVAILABLE")

  let entries = response.envs
  if (sharedInventory !== undefined) {
    if (
      !projectId ||
      !Array.isArray(sharedInventory?.data) ||
      sharedInventory.pagination?.next
    )
      throw new Error("API_DEPLOY_SHARED_ENV_INVENTORY_UNAVAILABLE")
    const shared = sharedInventory.data
      .filter(
        (entry) =>
          Array.isArray(entry.projectId) && entry.projectId.includes(projectId),
      )
      .map((entry) => ({
        ...entry,
        key:
          entry.key?.startsWith("EWATRADE_") &&
          REQUIRED_PRODUCTION_API_ENV_KEYS.includes(entry.key.slice(9))
            ? entry.key.slice(9)
            : entry.key,
      }))
      .filter(
        (entry) =>
          !response.envs.some(
            (plain) =>
              plain.key === entry.key &&
              plain.target?.includes("production") &&
              !plain.gitBranch,
          ),
      )
    entries = [...entries, ...shared]
  }
  const productionEntries = entries.filter(
    (entry) =>
      entry &&
      Array.isArray(entry.target) &&
      entry.target.includes("production") &&
      !entry.gitBranch &&
      typeof entry.key === "string",
  )
  const available = new Set(productionEntries.map((entry) => entry.key))
  const missing = REQUIRED_PRODUCTION_API_ENV_KEYS.filter(
    (key) => !available.has(key),
  )
  if (missing.length > 0)
    throw new Error(`API_DEPLOY_PRODUCTION_ENV_MISSING:${missing.join(",")}`)

  const unprotected = productionEntries
    .filter(
      (entry) => productionSecrets.has(entry.key) && entry.type !== "sensitive",
    )
    .map((entry) => entry.key)
  if (unprotected.length > 0)
    throw new Error(
      `API_DEPLOY_PRODUCTION_ENV_NOT_SENSITIVE:${unprotected.join(",")}`,
    )
}
