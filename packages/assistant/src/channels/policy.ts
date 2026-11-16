import type { Capability } from "../capabilities/types"

type Environment = Record<string, string | undefined>
/** Server rollout enrollment only; a canonical identity, consent and scope are still required. */
export function assistantWhatsAppUserAllowed(
  userId: string,
  permittedIds: readonly string[],
  env: Environment = process.env,
) {
  return Boolean(
    userId &&
      userId.length <= 128 &&
      userId.trim() === userId &&
      (env.ASSISTANT_WHATSAPP_ROLLOUT_MODE === "public" ||
        permittedIds.includes(userId)),
  )
}

/** Independent Tenant enrollment; a User pilot or consent grant cannot enroll a business. */
export function assistantWhatsAppPilotTenantIds(
  env: Environment = process.env,
) {
  return [
    ...new Set(
      (env.ASSISTANT_WHATSAPP_PILOT_TENANT_IDS ?? "")
        .split(",")
        .map((id) => id.trim())
        .filter((id) => id.length > 0 && id.length <= 128),
    ),
  ]
}
export function isAssistantWhatsAppPilotTenant(
  tenantId: string,
  env: Environment = process.env,
) {
  return assistantWhatsAppUserAllowed(
    tenantId,
    assistantWhatsAppPilotTenantIds(env),
    env,
  )
}
/** Configuration shape only; returns no credentials and grants no channel or merchant authority. */
export function assistantWhatsAppConfigurationValid(
  env: Environment = process.env,
): boolean {
  const token = env.WHATSAPP_OTP_ACCESS_TOKEN?.trim()
  const phone = env.WHATSAPP_OTP_PHONE_NUMBER_ID?.trim()
  const display = env.ASSISTANT_WHATSAPP_DISPLAY_NUMBER?.trim().replace(
    /^\+/,
    "",
  )
  return Boolean(
    token &&
      phone &&
      /^\d+$/.test(phone) &&
      display &&
      /^[1-9]\d{7,14}$/.test(display),
  )
}

/** Exact server release selection. Wildcards and substrings never select a capability. */
export function assistantWhatsAppReleasedCapabilityIds(
  env: Environment = process.env,
) {
  return [
    ...new Set(
      (env.ASSISTANT_WHATSAPP_RELEASED_CAPABILITY_IDS ?? "")
        .split(",")
        .map((id) => id.trim())
        .filter((id) => id.length > 0 && id.length <= 128),
    ),
  ].sort()
}

export function whatsAppChannelPolicy(env: Environment = process.env) {
  return {
    reads: env.ASSISTANT_WHATSAPP_READS_ENABLED === "true",
    writes: env.ASSISTANT_WHATSAPP_WRITES_ENABLED === "true",
    media: env.ASSISTANT_WHATSAPP_MEDIA_ENABLED === "true",
    localSource: env.APP_ENV === "local" && env.NODE_ENV !== "production",
    publicRelease: env.ASSISTANT_WHATSAPP_ROLLOUT_MODE === "public",
    // Preview pilots retain both finite user and Tenant enrollment in the principal resolver.
    previewPilotRelease:
      env.APP_ENV === "preview" &&
      env.ASSISTANT_WHATSAPP_ROLLOUT_MODE === "pilot",
    releasedCapabilityIds: assistantWhatsAppReleasedCapabilityIds(env),
  }
}
/** Compatibility and rollout are independent of canonical role/scope/Book authority. */
/**
 * Writes whose native chat review is newer than their web review. They stay on
 * web review (or the app) until named in ASSISTANT_WHATSAPP_NATIVE_REVIEW_ACTIONS,
 * so releasing a capability for web review never switches it to chat confirmation.
 */
export const stagedNativeReviewActions = [
  "order_create",
  "stock_receive",
  "payment_record",
  "product_price_update",
  "order_attachment_add",
  "returnable_movement_record",
  "service_intake",
  "service_job_line_transition",
  "service_job_assign",
  "shipment_create",
  "shipment_receive",
  "shipment_cost_adjust",
] as const
/** Planned in the app but released to WhatsApp alone by its own channel rollout. */
export function whatsAppAheadOfApp(capability: Capability) {
  return (
    capability.rollout === "planned" &&
    capability.whatsapp?.aheadOfApp === true &&
    capability.whatsapp.mode === "native"
  )
}
export function stagedNativeReviewReleased(
  action: string | undefined,
  env: Environment = process.env,
) {
  if (!stagedNativeReviewActions.some((staged) => staged === action))
    return true
  return (env.ASSISTANT_WHATSAPP_NATIVE_REVIEW_ACTIONS ?? "")
    .split(",")
    .map((value) => value.trim())
    .includes(action ?? "")
}

export function whatsAppCapabilityEnabled(
  capability: Capability,
  env: Environment = process.env,
) {
  const policy = whatsAppChannelPolicy(env)
  if (
    capability.mode === "write" &&
    !stagedNativeReviewReleased(capability.action, env)
  )
    return false
  if (
    !capability.clients.includes("whatsapp") ||
    !capability.whatsapp ||
    capability.whatsapp.mode !==
      (capability.mode === "draft" ? "app_review" : "native") ||
    !(
      ["source", "pilot", "enabled"].includes(capability.rollout) ||
      whatsAppAheadOfApp(capability)
    ) ||
    capability.whatsapp.rollout === "planned" ||
    !(capability.mode === "read" ? policy.reads : policy.writes)
  )
    return false
  return (
    capability.whatsapp.rollout === "pilot" ||
    capability.whatsapp.rollout === "enabled" ||
    (capability.whatsapp.rollout === "source" &&
      (policy.localSource ||
        ((policy.publicRelease || policy.previewPilotRelease) &&
          policy.releasedCapabilityIds.includes(capability.id))))
  )
}

/** Draft-only web review. App execution and native WhatsApp confirmation stay separate. */
export function whatsAppWebReviewDraftEnabled(
  capability: Capability,
  env: Environment = process.env,
) {
  const policy = whatsAppChannelPolicy(env)
  return (
    capability.mode === "write" &&
    capability.clients.includes("dashboard") &&
    capability.rollout !== "planned" &&
    policy.writes &&
    (policy.localSource ||
      ((policy.publicRelease || policy.previewPilotRelease) &&
        policy.releasedCapabilityIds.includes(capability.id)))
  )
}
/** Both linked transports use the same reviewed capability contracts and role ceilings. */
export function telegramNativeCapability(capability: Capability) {
  return (
    capability.mode !== "draft" &&
    capability.clients.includes("whatsapp") &&
    capability.whatsapp?.mode === "native" &&
    ["source", "pilot", "enabled"].includes(capability.whatsapp.rollout) &&
    ["source", "pilot", "enabled"].includes(capability.rollout) &&
    (capability.mode === "read" ||
      !stagedNativeReviewActions.some((action) => action === capability.action))
  )
}

export function telegramCapabilityReleased(
  capability: Capability,
  env: Environment = process.env,
) {
  return (
    env.ASSISTANT_TELEGRAM_ENABLED === "true" &&
    (env.ASSISTANT_TELEGRAM_RELEASED_CAPABILITY_IDS ?? "")
      .split(",")
      .some((id) => id.trim() === capability.id)
  )
}

export function linkedCapabilityEnabled(
  capability: Capability,
  channel: "telegram" | "whatsapp" = "whatsapp",
  env: Environment = process.env,
) {
  return channel === "telegram"
    ? telegramNativeCapability(capability) &&
        telegramCapabilityReleased(capability, env)
    : whatsAppCapabilityEnabled(capability, env)
}

/** Stable policy evidence; source-test/doc edits do not invalidate saved replies. */
export function whatsAppCapabilityPolicyStamp(
  manifest: readonly Capability[],
  env: Environment = process.env,
) {
  return {
    version: "whatsapp-policy-v2",
    ...whatsAppChannelPolicy(env),
    capabilities: manifest
      .filter((capability) => capability.clients.includes("whatsapp"))
      .map((capability) => ({
        id: capability.id,
        mode: capability.mode,
        rollout: capability.rollout,
        whatsapp: capability.whatsapp ?? null,
      }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  }
}
export const WHATSAPP_TRANSPORT_LIMITS = {
  MINUTE: {
    user: { ingress: 20, deliveryAttempts: 60 },
    tenant: { ingress: 100, deliveryAttempts: 300 },
  },
  DAY: {
    user: { ingress: 200, deliveryAttempts: 2000 },
    tenant: { ingress: 1000, deliveryAttempts: 10000 },
  },
} as const
export const WHATSAPP_USAGE_RETENTION_AFTER_WINDOW_MS = 60 * 60_000
