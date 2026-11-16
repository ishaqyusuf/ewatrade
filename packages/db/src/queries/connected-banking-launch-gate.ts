/**
 * Connected business banking (Kuda Business, Monnify) is preview-only until
 * implemented and verified (owner, 16 Nov 2026). Local, dev and preview keep
 * it on for building and review. Production stays off unless
 * CONNECTED_BANKING_LAUNCH_APPROVED=true, and even then only for businesses
 * listed in CONNECTED_BANKING_PILOT_TENANT_IDS (comma-separated).
 */
type GateEnv = Partial<
  Record<
    | "APP_ENV"
    | "DEV_PROFILE"
    | "NODE_ENV"
    | "VERCEL_ENV"
    | "CONNECTED_BANKING_LAUNCH_APPROVED"
    | "CONNECTED_BANKING_PILOT_TENANT_IDS"
    | "CONNECTED_BANKING_APPROVED_CAPABILITIES",
    string
  >
>

function isProductionRuntime(env: GateEnv) {
  if (
    env.APP_ENV === "production" ||
    env.DEV_PROFILE === "prod" ||
    env.DEV_PROFILE === "production" ||
    env.VERCEL_ENV === "production"
  )
    return true

  // Vercel's Preview API runs a production build against the Preview profile.
  const confirmedPreview =
    env.APP_ENV === "preview" &&
    env.DEV_PROFILE === "preview" &&
    env.VERCEL_ENV === "preview"
  return env.NODE_ENV === "production" && !confirmedPreview
}

export function connectedBankingPilotTenantIds(env: GateEnv = process.env) {
  return [
    ...new Set(
      (env.CONNECTED_BANKING_PILOT_TENANT_IDS ?? "")
        .split(",")
        .map((id) => id.trim())
        .filter((id) => id.length > 0 && id.length <= 128),
    ),
  ]
}

export function connectedBankingRuntimeEnvironment(env: GateEnv = process.env) {
  return env.APP_ENV === "production" ? "LIVE" : "TEST"
}

/** Runtime-level availability. Production also needs a tenant allowlist match. */
export function isConnectedBankingLaunchApproved(env: GateEnv = process.env) {
  if (isProductionRuntime(env))
    return (
      env.APP_ENV === "production" &&
      env.DEV_PROFILE === "prod" &&
      env.NODE_ENV === "production" &&
      env.CONNECTED_BANKING_LAUNCH_APPROVED === "true" &&
      connectedBankingPilotTenantIds(env).length > 0
    )
  return (
    ["local", "dev", "preview"].includes(env.APP_ENV ?? "") ||
    (env.NODE_ENV === "test" && !env.APP_ENV)
  )
}

/** Business-level availability: the gate every connected banking read and write uses. */
export function isConnectedBankingEnabledForTenant(
  tenantId: string,
  env: GateEnv = process.env,
) {
  if (!tenantId || !isConnectedBankingLaunchApproved(env)) return false
  if (!isProductionRuntime(env)) return true
  return connectedBankingPilotTenantIds(env).includes(tenantId)
}

/** Approval for one money workflow, provider environment and pilot business. */
export function isConnectedBankingCapabilityEnabled(
  input: {
    tenantId: string
    provider: "KUDA" | "MONNIFY"
    environment: "TEST" | "LIVE"
    capability:
      | "payment_confirmation"
      | "payouts"
      | "payout_provider_authorization"
  },
  env: GateEnv = process.env,
) {
  if (!isConnectedBankingEnabledForTenant(input.tenantId, env)) return false
  if (!connectedBankingPilotTenantIds(env).includes(input.tenantId))
    return false

  if (input.environment !== connectedBankingRuntimeEnvironment(env))
    return false

  const approval = `${input.provider}:${input.environment}:${input.capability}`
  return (env.CONNECTED_BANKING_APPROVED_CAPABILITIES ?? "")
    .split(",")
    .some((value) => value.trim() === approval)
}
