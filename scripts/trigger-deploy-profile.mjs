import { applyDatabaseProfile } from "./database-profile.mjs"
import { EWATRADE_TRIGGER_TARGETS } from "./release-trigger-target.mjs"

/**
 * Prefixed so one Vercel shared variable can serve every EwaTrade project
 * without colliding with other products; the SDK's default name is a fallback.
 */
export const TRIGGER_SECRET_KEY_ENV = "EWATRADE_TRIGGER_SECRET_KEY"

export function triggerSecretKeyFrom(env) {
  return (
    env[TRIGGER_SECRET_KEY_ENV]?.trim() || env.TRIGGER_SECRET_KEY?.trim() || ""
  )
}

// Trigger.dev issues tr_prod_sk_ keys today; older projects keep valid
// tr_prod_ keys. Public (pk_) keys and empty suffixes are refused.
const HOSTED_PROD_SECRET_KEY =
  /^tr_prod_(?:sk_[A-Za-z0-9_-]{1,512}|(?!sk_|pk_)[A-Za-z0-9_-]{1,512})$/

const assistantWhatsAppFlags = [
  "ASSISTANT_WHATSAPP_ENABLED",
  "ASSISTANT_WHATSAPP_READS_ENABLED",
  "ASSISTANT_WHATSAPP_WRITES_ENABLED",
  "ASSISTANT_WHATSAPP_MEDIA_ENABLED",
  "ASSISTANT_WHATSAPP_SETUP_ENABLED",
  "ASSISTANT_WHATSAPP_PRODUCT_ENABLED",
  "ASSISTANT_WHATSAPP_WORKFLOW_WRITES_ENABLED",
]

const manualReceiptFlags = [
  "MANUAL_RECEIPT_PROCESSING_ENABLED",
  "MANUAL_RECEIPT_PROCESSOR_APPROVED",
  "MANUAL_RECEIPT_WORKER_ADMITTED",
]

// Shared plan readers run inside jobs as well as the API. These are server-only
// projection settings; no credentials or web checkout gates are added here.
const ownerBillingReaderKeys = [
  "OWNER_BILLING_ENABLED",
  "STORE_BILLING_ENABLED",
  "STORE_BILLING_ENVIRONMENT",
  "APP_STORE_REVIEW_SANDBOX_ENABLED",
  "APP_STORE_REVIEW_OWNER_IDS",
]

// Website & domain jobs (packages/jobs/src/handlers/domain-*.ts): the
// domain-intent re-check calls the domain search service; registration,
// reconciliation and connection checks call the registrars and Vercel and
// decrypt the saved owner details.
const domainJobKeys = [
  "DOMAIN_PAYSTACK_MODE",
  "DOMAIN_PAYSTACK_SECRET_KEY",
  "DOMAIN_SEARCH_SERVICE_URL",
  "DOMAIN_SEARCH_SERVICE_SECRET",
  "DOMAIN_DATA_ENCRYPTION_KEY",
  "DOMAIN_MANAGED_NAMESERVERS",
  "GO54_API_BASE_URL",
  "GO54_API_USERNAME",
  "GO54_API_KEY",
  "OPENPROVIDER_API_BASE_URL",
  "OPENPROVIDER_API_USERNAME",
  "OPENPROVIDER_API_PASSWORD",
  "DYNADOT_API_BASE_URL",
  "DYNADOT_API_KEY",
  "VERCEL_API_TOKEN",
  "VERCEL_TEAM_ID",
  "VERCEL_STOREFRONT_PROJECT_ID",
]

export const TRIGGER_JOB_ENV_KEYS = [
  "APP_ENV",
  ...ownerBillingReaderKeys,
  "CONNECTED_BANKING_IN_APP_NOTIFICATIONS_ENABLED",
  "CONNECTED_BANKING_LAUNCH_APPROVED",
  "CONNECTED_BANKING_PILOT_TENANT_IDS",
  "JOB_SCHEDULE_MODE",
  "API_URL",
  "INTERNAL_API_KEY",
  "ASSISTANT_TELEGRAM_ENABLED",
  ...assistantWhatsAppFlags,
  "ASSISTANT_WHATSAPP_ROLLOUT_MODE",
  "ASSISTANT_API_PROTECTION_BYPASS_SECRET",
  "ASSISTANT_API_PROTECTION_BYPASS_HOST",
  "ASSISTANT_VOICE_GATEWAY_SECRET",
  "ASSISTANT_TRANSCRIBE_MODEL",
  "ASSISTANT_XAI_API_KEY",
  "ASSISTANT_OPENAI_API_KEY",
  "XAI_API_KEY",
  "ASSISTANT_OPENAI_STT_MICROS_PER_MINUTE",
  "ASSISTANT_XAI_STT_MICROS_PER_MINUTE",
  "ASSISTANT_VOICE_PRICING_VERSION",
  "NEXT_PUBLIC_LOGLY_DASHBOARD_ENABLED",
  "LOGLY_COLLECTOR_URL",
  "LOGLY_DASHBOARD_PROJECT_KEY",
  "BLOB_STORE_ID",
  "BLOB_READ_WRITE_TOKEN",
  "CATALOG_PHOTO_CLEANUP_ENABLED",
  "CATALOG_PHOTO_REVIEW_OPENAI_API_KEY",
  "CATALOG_IMAGE_OPENAI_API_KEY",
  ...manualReceiptFlags,
  "MANUAL_RECEIPT_OPENAI_API_KEY",
  "MANUAL_RECEIPT_MODEL",
  "MANUAL_RECEIPT_MAX_DAILY_REQUESTS",
  "MANUAL_RECEIPT_MAX_DAILY_TOKENS",
  "MANUAL_RECEIPT_RESERVED_TOKENS",
  "MANUAL_RECEIPT_MAX_DAILY_IMAGES",
  "MANUAL_RECEIPT_OLDEST_DAYS",
  "MANUAL_RECEIPT_FUTURE_MINUTES",
  "OPENAI_API_KEY",
  "EWATRADE_DATABASE_URL",
  "PERFORMANCE_TRACE",
  "EMAIL_DELIVERY_MODE",
  "EMAIL_FROM",
  "EMAIL_REPLY_TO",
  // Lifecycle marketing sweep (packages/jobs/src/lifecycle.ts).
  "GROWTH_LIFECYCLE_ENABLED",
  "GROWTH_LIFECYCLE_PLAYS",
  "LIFECYCLE_EMAIL_FROM",
  "LIFECYCLE_EMAIL_REPLY_TO",
  "LIFECYCLE_LINK_SECRET",
  "LIFECYCLE_API_URL",
  "NEXT_PUBLIC_API_URL",
  "NEXT_PUBLIC_PLATFORM_DOMAIN",
  "QA_POLICY_URL",
  "QA_POLICY_READ_KEY",
  "MARKETING_INBOX_EMAILS",
  "NEXT_PUBLIC_DASHBOARD_URL",
  "PLAY_REFUND_REVIEW_ALERTS_ENABLED",
  "PLAY_REFUND_REVIEW_ALERT_EMAILS",
  "ACCOUNT_PRIVACY_NOTICE_ALERTS_ENABLED",
  "ACCOUNT_PRIVACY_NOTICE_ALERT_EMAILS",
  "COMMUNICATIONS_CREDENTIAL_ENCRYPTION_KEY",
  "META_APP_SECRET",
  "PAYSTACK_SECRET_KEY",
  "PRESCRIPTION_DATA_ENCRYPTION_KEY",
  "QA_MESSAGING_TEST_ADAPTER_ENABLED",
  "REDIS_URL",
  "RESEND_API_KEY",
  "SENTRY_DSN",
  "SENTRY_RELEASE",
  "SERVICE_SMS_WEBHOOK_TOKEN",
  "SERVICE_SMS_WEBHOOK_URL",
  "SERVICE_WHATSAPP_WEBHOOK_TOKEN",
  "SERVICE_WHATSAPP_WEBHOOK_URL",
  "TEST_EMAILS",
  "TEST_EMAIL",
  TRIGGER_SECRET_KEY_ENV,
  "WEBSITE_DOMAINS_LAUNCH_APPROVED",
  "WHATSAPP_WEBHOOK_VERIFY_TOKEN",
  ...domainJobKeys,
]

const isolatedPreviewKeys = new Set([
  "MANUAL_RECEIPT_OPENAI_API_KEY",
  "INTERNAL_API_KEY",
  "ASSISTANT_API_PROTECTION_BYPASS_SECRET",
  "ASSISTANT_API_PROTECTION_BYPASS_HOST",
  "ASSISTANT_OPENAI_API_KEY",
  "XAI_API_KEY",
  "ASSISTANT_VOICE_GATEWAY_SECRET",
  "ASSISTANT_XAI_API_KEY",
  "BLOB_STORE_ID",
  "BLOB_READ_WRITE_TOKEN",
  "CATALOG_PHOTO_REVIEW_OPENAI_API_KEY",
  "CATALOG_IMAGE_OPENAI_API_KEY",
  "OPENAI_API_KEY",
  "COMMUNICATIONS_CREDENTIAL_ENCRYPTION_KEY",
  "META_APP_SECRET",
  "PAYSTACK_SECRET_KEY",
  "PRESCRIPTION_DATA_ENCRYPTION_KEY",
  "REDIS_URL",
  "RESEND_API_KEY",
  "SERVICE_SMS_WEBHOOK_TOKEN",
  "SERVICE_SMS_WEBHOOK_URL",
  "SERVICE_WHATSAPP_WEBHOOK_TOKEN",
  "SERVICE_WHATSAPP_WEBHOOK_URL",
  TRIGGER_SECRET_KEY_ENV,
  "WEBSITE_DOMAINS_LAUNCH_APPROVED",
  "WHATSAPP_WEBHOOK_VERIFY_TOKEN",
  "DOMAIN_PAYSTACK_MODE",
  "DOMAIN_PAYSTACK_SECRET_KEY",
  // Preview jobs must never buy names or change DNS with Production accounts.
  "DOMAIN_DATA_ENCRYPTION_KEY",
  "GO54_API_KEY",
  "OPENPROVIDER_API_PASSWORD",
  "DYNADOT_API_KEY",
  "VERCEL_API_TOKEN",
])

function assertAssistantWorkerProtection(env) {
  const secret = env.ASSISTANT_API_PROTECTION_BYPASS_SECRET?.trim()
  const host = env.ASSISTANT_API_PROTECTION_BYPASS_HOST?.trim()
  if (!secret && !host) return
  let url
  try {
    url = new URL(env.API_URL)
  } catch {
    throw new Error("Assistant worker protection configuration invalid.")
  }
  if (
    !secret ||
    !host ||
    env.APP_ENV !== "preview" ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    host !== url.hostname ||
    !/^ewatrade(?:-api)?-[a-z0-9]+-ishaqyusufs-projects\.vercel\.app$/.test(
      host,
    ) ||
    /[\r\n]/.test(secret)
  ) {
    throw new Error("Assistant worker protection configuration invalid.")
  }
}

// Hosted task loading does not receive user-defined TRIGGER_* variables.
// Resolve the config from the application's fixed mapping, while the deploy
// wrapper continues to require and validate the selected file's project ID.
export function triggerProjectForConfigEnv(env) {
  const target = EWATRADE_TRIGGER_TARGETS[env.APP_ENV]
  if (target) return target.projectRef
  return triggerProjectForEnv(env)
}

export function triggerProjectForEnv(env) {
  const project = env.TRIGGER_PROJECT_ID?.trim()
  if (!project)
    throw new Error("TRIGGER_PROJECT_ID is required to configure jobs.")
  const target = EWATRADE_TRIGGER_TARGETS[env.APP_ENV]
  if (target && project !== target.projectRef) {
    throw new Error(
      "TRIGGER_PROJECT_ID does not match the selected application environment.",
    )
  }
  return project
}

export function assertTriggerDeployProfile(env) {
  const scheduleMode = env.JOB_SCHEDULE_MODE?.trim()
  if (scheduleMode && !["standard", "prelaunch"].includes(scheduleMode)) {
    throw new Error("JOB_SCHEDULE_MODE must be standard or prelaunch.")
  }
  if (env.APP_ENV !== "preview" && env.APP_ENV !== "production") {
    throw new Error(
      "Jobs deployment requires an explicit Preview or Production profile.",
    )
  }
  const databaseMode = env.APP_ENV === "production" ? "prod" : "preview"
  if (
    env.DEV_PROFILE !== env.APP_ENV ||
    env.EWATRADE_ENV_MODE !== databaseMode ||
    env.DATABASE_PROFILE_VERIFIED !== "1" ||
    !env.EWATRADE_DATABASE_URL?.trim()
  ) {
    throw new Error(
      "Jobs deployment requires the matching verified workspace database profile.",
    )
  }
  triggerProjectForEnv(env)
  if (!HOSTED_PROD_SECRET_KEY.test(triggerSecretKeyFrom(env))) {
    throw new Error(
      `The selected jobs profile requires its own hosted prod ${TRIGGER_SECRET_KEY_ENV} (tr_prod_sk_… or tr_prod_…).`,
    )
  }
  if (
    env.TRIGGER_API_URL &&
    env.TRIGGER_API_URL !== "https://api.trigger.dev"
  ) {
    throw new Error("Jobs deployment refuses an alternate Trigger API URL.")
  }
  if (env.TRIGGER_PREVIEW_BRANCH || env.TRIGGER_EXISTING_DEPLOYMENT_ID) {
    throw new Error(
      "Jobs deployment refuses branch or existing-deployment overrides.",
    )
  }
  if (
    env.TRIGGER_PROJECT_REF &&
    env.TRIGGER_PROJECT_REF !== env.TRIGGER_PROJECT_ID
  ) {
    throw new Error(
      "Jobs deployment refuses a conflicting Trigger project reference.",
    )
  }
  assertAssistantWorkerProtection(env)
  if (
    env.APP_ENV === "preview" &&
    env.ASSISTANT_WHATSAPP_ENABLED?.trim() !== "true" &&
    assistantWhatsAppFlags.some((key) => {
      const value = env[key]?.trim()
      return value && value !== "false"
    })
  ) {
    throw new Error("Disabled Preview jobs require every WhatsApp gate off.")
  }
}

// Runtime values come from the selected file. The root loader also includes the
// base file and parent process; those must never supply a missing jobs secret.
export function selectedTriggerDeployEnvironment(env, selected, production) {
  if (
    selected.EWATRADE_DATABASE_URL?.trim() !== env.EWATRADE_DATABASE_URL?.trim()
  ) {
    throw new Error(
      "Jobs deployment requires the selected file's verified database URL.",
    )
  }
  const result = { ...env }
  for (const key of [
    ...TRIGGER_JOB_ENV_KEYS,
    ...(env.APP_ENV === "preview"
      ? ["STORE_BILLING_PRODUCTION_CHECKOUT_ENABLED"]
      : []),
    "TRIGGER_SECRET_KEY",
    "TRIGGER_PROJECT_ID",
    "TRIGGER_PROFILE",
    "TRIGGER_ACCESS_TOKEN",
  ]) {
    if (key === "APP_ENV") continue
    delete result[key]
    const value = selected[key]?.trim()
    if (value) result[key] = value
  }
  // Both names resolve to the selected file's key, never a base-file one.
  const secretKey = triggerSecretKeyFrom(selected)
  if (secretKey) {
    result[TRIGGER_SECRET_KEY_ENV] = secretKey
    result.TRIGGER_SECRET_KEY = secretKey
  }
  if (env.APP_ENV === "preview") {
    for (const key of isolatedPreviewKeys) {
      const productionValue =
        key === TRIGGER_SECRET_KEY_ENV
          ? triggerSecretKeyFrom(production)
          : production[key]?.trim()
      if (result[key] && result[key] === productionValue) {
        throw new Error(`Preview jobs refuses the Production value for ${key}.`)
      }
    }
  }
  applyDatabaseProfile(result, production.EWATRADE_DATABASE_URL)
  assertTriggerDeployProfile(result)
  return result
}

export function triggerDeployCommand(command, env) {
  assertTriggerDeployProfile(env)
  const safeFlags = new Set([
    "--dry-run",
    "--skip-update-check",
    "--skip-telemetry",
    "--skip-promotion",
    "--plain",
    "--no-cache",
  ])
  if (
    command[0] !== "trigger" ||
    command[1] !== "deploy" ||
    command.slice(2).some((arg) => !safeFlags.has(arg))
  ) {
    throw new Error(
      "Jobs deployment refuses CLI overrides; use the selected workspace profile.",
    )
  }
  const target = EWATRADE_TRIGGER_TARGETS[env.APP_ENV]
  return [
    "trigger",
    "deploy",
    ...command.slice(2),
    "--env",
    target.providerEnvironment,
    "--project-ref",
    target.projectRef,
    "--config",
    "trigger.config.ts",
    "--env-file",
    "/dev/null",
    "--skip-update-check",
    ...(env.TRIGGER_PROFILE?.trim()
      ? ["--profile", env.TRIGGER_PROFILE.trim()]
      : []),
  ]
}

export function syncedTriggerJobEnvironment(env) {
  assertTriggerDeployProfile(env)
  const result = Object.fromEntries(
    TRIGGER_JOB_ENV_KEYS.flatMap((key) => {
      const value = env[key]?.trim()
      return value ? [[key, value]] : []
    }),
  )
  // This profile was verified above; never take a hosted profile selector from
  // an unrelated shell/base file. Omitted settings explicitly clear old opt-ins.
  result.DEV_PROFILE = env.APP_ENV
  for (const key of [
    "OWNER_BILLING_ENABLED",
    "STORE_BILLING_ENABLED",
    "APP_STORE_REVIEW_SANDBOX_ENABLED",
    "GROWTH_LIFECYCLE_ENABLED",
    "CONNECTED_BANKING_IN_APP_NOTIFICATIONS_ENABLED",
    "CONNECTED_BANKING_LAUNCH_APPROVED",
  ])
    result[key] = env[key]?.trim() === "true" ? "true" : "false"
  result.CONNECTED_BANKING_PILOT_TENANT_IDS =
    env.CONNECTED_BANKING_PILOT_TENANT_IDS?.trim() || ""
  result.STORE_BILLING_ENVIRONMENT = env.STORE_BILLING_ENVIRONMENT?.trim() || ""
  result.APP_STORE_REVIEW_OWNER_IDS =
    result.APP_STORE_REVIEW_SANDBOX_ENABLED === "true"
      ? env.APP_STORE_REVIEW_OWNER_IDS?.trim() || "[]"
      : "[]"
  // Revoking any receipt gate also clears previously deployed opt-ins.
  const receiptAdmitted = manualReceiptFlags.every(
    (key) => env[key]?.trim() === "true",
  )
  for (const key of manualReceiptFlags)
    result[key] = receiptAdmitted ? "true" : "false"
  if (
    receiptAdmitted &&
    (!result.MANUAL_RECEIPT_OPENAI_API_KEY || !result.MANUAL_RECEIPT_MODEL)
  )
    throw new Error(
      "Receipt assessment admission requires its own key and explicit model.",
    )
  // Always overwrite a previously deployed opt-in when the selected file unsets it.
  result.JOB_SCHEDULE_MODE = env.JOB_SCHEDULE_MODE?.trim() || "standard"
  result.ASSISTANT_TELEGRAM_ENABLED =
    env.ASSISTANT_TELEGRAM_ENABLED?.trim() === "true" ? "true" : "false"
  if (
    env.APP_ENV === "preview" &&
    env.ASSISTANT_WHATSAPP_ENABLED?.trim() !== "true"
  ) {
    for (const key of assistantWhatsAppFlags) result[key] = "false"
  }
  return result
}
