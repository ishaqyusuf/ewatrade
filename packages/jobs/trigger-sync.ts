import { syncEnvVars } from "@trigger.dev/build/extensions/core"
import type { BuildExtension } from "@trigger.dev/core/v3/build"
import { EWATRADE_TRIGGER_TARGETS } from "../../scripts/release-trigger-target.mjs"
import { syncedTriggerJobEnvironment } from "../../scripts/trigger-deploy-profile.mjs"

export function jobEnvironmentSync(
  env: Record<string, string | undefined>,
): BuildExtension {
  // Trigger catches callback errors. Validate before invoking the extension
  // so a bad target or billing profile stops the build instead of skipping sync.
  return {
    name: "EwaTradeJobEnvironment",
    async onBuildComplete(context, manifest) {
      if (context.target === "dev") return
      const target =
        env.APP_ENV === "preview"
          ? EWATRADE_TRIGGER_TARGETS.preview
          : EWATRADE_TRIGGER_TARGETS.production
      if (context.config.project !== target.projectRef)
        throw new Error("Jobs sync target does not match the selected project.")
      const profile = syncedTriggerJobEnvironment(env)
      // Production owns its runtime settings. Emit no sync layer, even for
      // missing keys. Keep profile validation above for both environments.
      if (env.APP_ENV === "production") return
      const payload = previewReaders(profile, env)
      const extension = syncEnvVars(() => payload, { override: true })
      if (!extension.onBuildComplete)
        throw new Error("Missing Trigger sync hook.")
      await extension.onBuildComplete(context, manifest)
    },
  }
}

function previewReaders(
  profile: Record<string, string>,
  env: Record<string, string | undefined>,
) {
  const enabled =
    profile.OWNER_BILLING_ENABLED === "true" ||
    profile.STORE_BILLING_ENABLED === "true"
  if (
    profile.APP_STORE_REVIEW_SANDBOX_ENABLED !== "false" ||
    (enabled &&
      (profile.OWNER_BILLING_ENABLED !== "true" ||
        profile.STORE_BILLING_ENABLED !== "true" ||
        profile.STORE_BILLING_ENVIRONMENT !== "sandbox" ||
        env.STORE_BILLING_PRODUCTION_CHECKOUT_ENABLED !== "false" ||
        env.APP_STORE_REVIEW_SANDBOX_ENABLED !== "false"))
  )
    throw new Error(
      "Preview jobs require isolated sandbox readers or disabled billing.",
    )

  // Only these constants may replace hosted Preview values. Existing credentials,
  // notification settings and schedule ownership stay with the provider.
  return {
    APP_ENV: "preview",
    DEV_PROFILE: "preview",
    OWNER_BILLING_ENABLED: String(enabled),
    STORE_BILLING_ENABLED: String(enabled),
    STORE_BILLING_ENVIRONMENT: "sandbox",
    STORE_BILLING_PRODUCTION_CHECKOUT_ENABLED: "false",
    APP_STORE_REVIEW_SANDBOX_ENABLED: "false",
    APP_STORE_REVIEW_OWNER_IDS: "[]",
  }
}
