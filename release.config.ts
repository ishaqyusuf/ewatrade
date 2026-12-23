// `bun release` (local-infra-kit). On main it releases Production; on any other
// branch, or with --preview, it releases Preview. Each part is released only when
// its files changed since that part's last release (tags release/<env>/<part>).
const team = "team_BV5rgKHJH4fMyFL1YfscZIZK"

// Env names the release's env check skips. The code reads them, but the deployed
// app doesn't need them today. Move a name out of these lists when that changes.
const featuresOff = [
  // Paystack web billing is independently default-off. Missing provider config
  // must not block an Apple-only deployment; runtime checks still refuse it.
  "PAYSTACK_SECRET_KEY",
  "PAYSTACK_SUBSCRIPTION_SECRET_KEY",
  "PAYSTACK_SUBSCRIPTION_WEBHOOK_SECRET", // whsec_; signs Paystack-Signature
  "WEB_BILLING_ENVIRONMENT",
  // Paid-owner privacy review remains default-off until its exact policy and
  // operational acceptance are installed; source deployment does not enable it.
  "ACCOUNT_PRIVACY_SUBSCRIPTION_RETENTION_ENABLED",
  "ACCOUNT_PRIVACY_SUBSCRIPTION_POLICY_JSON",
  "ACCOUNT_PRIVACY_APPROVED_SUBSCRIPTION_POLICY_SHA256",
  "ACCOUNT_PRIVACY_SUBSCRIPTION_PROCESSING_ENABLED",
  "ACCOUNT_PRIVACY_PROFILE_POLICY_JSON",
  "ACCOUNT_PRIVACY_APPROVED_PROFILE_POLICY_SHA256",
  "PLAY_PACKAGE_NAME", // Google Play billing: add before enabling STORE_BILLING_ENABLED
  "ACCOUNT_PRIVACY_OTP_SECRET", // add both before enabling account-privacy requests
  "ACCOUNT_PRIVACY_NOTICE_RECIPIENT_HMAC_KEY",
  "CATALOG_PHOTO_REVIEW_OPENAI_API_KEY", // photo review is off
  "APPLE_CLIENT_IDS", // Sign in with Apple, iOS only
]
const tooling = [
  "APP_UPDATE_BACKEND", // local app-update publisher tooling only
  "APP_UPDATE_PUBLISH_TOKEN", // local app-update publisher credential only
  "SENTRY_AUTH_TOKEN", // build-time source map upload
  "DEV_PROFILE", // local env-profile selector
  "DEBUG_PERF", // local performance debugging
  "ASSISTANT_LIVE_SMOKE", // opt-in live model tests, never set on a deployment
  "ASSISTANT_LIVE_MEASURE", // opt-in live setup measurement, tests only
  "RUN_*", // opt-in integration checks, tests only; never set on a deployment
  "*_QA_*", // QA fixture ids and switches (D05_QA_…, S03_QA_…)
]
const optional = [
  "JOB_SCHEDULE_MODE", // standard by default; reviewed prelaunch cadence is opt-in
  "LOGLY_COLLECTOR_URL", // Logly logging stays off without these
  "LOGLY_PROJECT_KEY",
  "LOGLY_MOBILE_PROJECT_KEY",
  "NEXT_PUBLIC_LOGLY_ENABLED",
  "NEXT_PUBLIC_LOGLY_PROJECT",
  "EARLY_ACCESS_LINK_TTL_DAYS", // has a default
  "PLATFORM_DOMAIN", // defaults to ewatrade.com
  "NEXT_PUBLIC_CHAT_URL", // falls back to CHAT_URL
  "STORE_CONVERSATION_TEXT_SAFETY_OPENAI_API_KEY", // falls back to OPENAI_API_KEY
]
const notNeeded = [...featuresOff, ...tooling, ...optional]
// Read only by the API (and wapi); the web apps see them through shared packages.
const apiOnly = [
  "ASSISTANT_APPROVAL_SIGNING_KEY",
  "ASSISTANT_VOICE_PUBLISH_SECRET",
  "BLOB_READ_WRITE_TOKEN",
  "BLOB_STORE_ID", // catalog photo queries in packages/db run only in the API
]
// Each app's Logly project; the others never send to it.
const loglyMarketing = [
  "LOGLY_MARKETING_PROJECT_KEY",
  "NEXT_PUBLIC_LOGLY_MARKETING_ENABLED",
]
// Hosted Preview runs without these test-feature flags, real email sending and
// the full URL set from .env.preview (owner decision, 6 Oct 2026). Production
// still checks every name here.
const previewOnly = [
  "ACCOUNT_PRIVACY_PROCESSING_ENABLED",
  "ACCOUNT_PRIVACY_COMPLETION_ENABLED",
  "ACCOUNT_PRIVACY_MEMBERSHIP_PROCESSING_ENABLED",
  "ACCOUNT_PRIVACY_CONVERSATION_ACCESS_PROCESSING_ENABLED",
  "ACCOUNT_PRIVACY_CONVERSATION_OUTCOME_PROCESSING_ENABLED",
  "PLAY_REFUND_REVIEW_INTAKE_ENABLED",
  "PLAY_REFUND_REVIEW_ALERTS_ENABLED",
  "PLAY_REFUND_REVIEW_ACK_ENABLED",
  "STORE_BILLING_ENABLED",
  "QA_ACCELERATOR_SECRET",
  "QA_MESSAGING_TEST_ADAPTER_ENABLED",
  "INTERNAL_API_KEY",
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "EMAIL_REPLY_TO",
  "EMAIL_DELIVERY_MODE",
  "MARKETING_INBOX_EMAILS",
  "STOREFRONT_URL",
  "NEXT_PUBLIC_STOREFRONT_URL",
  "NEXT_PUBLIC_DASHBOARD_URL",
  "NEXT_PUBLIC_MARKETING_URL",
  "NEXT_PUBLIC_API_URL",
  "API_URL",
  "BETTER_AUTH_URL",
  "BETTER_AUTH_PRODUCTION_URL",
]

export default {
  project: "ewatrade",
  // Vercel team shared variables are EWATRADE_-prefixed; apps map them back to
  // plain names at start-up (packages/utils/src/shared-env.ts).
  sharedEnvPrefix: "EWATRADE_",
  // A busy checkout releases from a clean copy of HEAD; its Prisma client is
  // git-ignored generated code.
  cleanCheckout: { prepare: ["bun run db:generate"] },
  components: [
    {
      // Runs first, before any new code goes live. Production asks for confirmation.
      name: "database",
      paths: ["packages/db/prisma/**", "packages/db/prisma.config.ts"],
      sharedPaths: false,
      beforePush: true,
      deploy: {
        preview: "bun run db:push --preview",
        production: "bun run db:push --prod",
      },
    },
    {
      // Vercel builds these from the Git push; the release waits until Ready.
      name: "dashboard",
      app: "apps/dashboard",
      vercel: { team, projects: ["ewatrade-dashboard"] },
      env: {
        ignore: [
          ...notNeeded,
          ...apiOnly,
          ...loglyMarketing,
          "VERCEL_STOREFRONT_PROJECT_ID", // used by a Trigger job, not the dashboard
          "VERCEL_API_TOKEN", // opt-in: lets signup create tenant domains on Vercel
        ],
        ignoreIn: { preview: previewOnly },
      },
    },
    {
      name: "marketing",
      app: "apps/marketing",
      vercel: { team, projects: ["ewatrade-marketing"] },
      env: {
        ignore: [
          ...notNeeded,
          ...apiOnly,
          "LOGLY_DASHBOARD_PROJECT_KEY",
          "ALLOWED_API_ORIGINS", // extra API/auth origins; same-origin pages don't need them
          "BETTER_AUTH_TRUSTED_ORIGINS",
          "NEXT_PUBLIC_PLATFORM_DOMAIN",
          "NEXT_PUBLIC_STOREFRONT_URL", // service pages fall back to STOREFRONT_URL
        ],
        ignoreIn: { preview: previewOnly },
      },
    },
    {
      // Each CLI-managed project has its own target and release history.
      name: "storefront",
      app: "apps/storefront",
      environments: ["preview"],
      paths: [
        "scripts/deploy-storefront-preview.mjs",
        "scripts/storefront-preview-guards.mjs",
      ],
      vercel: {
        team,
        projects: ["prj_jkmPCKSdIpnGYQnFS32WcNgBni2a"],
        gitDeploy: false,
      },
      deploy: {
        preview: "node scripts/deploy-storefront-preview.mjs --deploy",
      },
      env: {
        ignore: [
          ...notNeeded,
          ...apiOnly,
          ...loglyMarketing,
          "VERCEL_STOREFRONT_PROJECT_ID",
          "VERCEL_API_TOKEN",
        ],
        ignoreIn: { preview: previewOnly },
      },
    },
    {
      name: "storefront-production",
      app: "apps/storefront",
      environments: ["production"],
      paths: ["scripts/deploy-storefront-production.mjs"],
      vercel: {
        team,
        projects: ["prj_TyMj7dDShzxw0qIRgRjFXoXV0UNU"],
        gitDeploy: false,
      },
      deploy: {
        production: "node scripts/deploy-storefront-production.mjs",
      },
    },
    {
      // Vercel builds the API from the Git push too (scripts/build-api-vercel.mjs);
      // the release waits until Ready. Preview serves preview-api.ewatrade.com.
      name: "api",
      app: "apps/api",
      paths: [
        "scripts/build-api-vercel.mjs",
        "scripts/api-bundle-externals.mjs",
        // Imported by the isolated API projection checks.
        "apps/mobile/src/components/mobile/assistant/assistant-route-conversation.ts",
      ],
      vercel: { team, projects: ["ewatrade-api"] },
      env: {
        ignore: [
          ...notNeeded,
          ...loglyMarketing,
          "MARKETING_INBOX_EMAILS", // team notifications fall back to EMAIL_REPLY_TO
        ],
        ignoreIn: {
          preview: previewOnly,
          // Oversight's QA data route is refused in production; never set it there.
          production: ["OVERSIGHT_QA_KEY"],
        },
      },
    },
    {
      // Preview syncs only nonsecret billing reader settings and profile labels.
      name: "jobs",
      app: "packages/jobs",
      paths: [
        "scripts/trigger-deploy-profile.mjs",
        "scripts/with-trigger-profile.mjs",
        "scripts/release-trigger-target.mjs",
      ],
      deploy: {
        preview: "bun run jobs:preview:deploy",
        production: "bun run jobs:deploy",
      },
    },
    {
      // OTA update when a build with the same native fingerprint exists on the
      // channel; otherwise a new build.
      name: "mobile",
      // Signed Preview acceptance must bind navigation changes to its candidate.
      paths: [".maestro/**", "scripts/qa-smoke.ts"],
      // Cloud builds set APP_VARIANT/EAS_BUILD_PROFILE; APP_ENV is a local fallback.
      env: { ignore: ["APP_ENV"] },
      expo: {
        appDir: "apps/mobile",
        platforms: ["android"],
        // The global EAS CLI is shared with other apps' accounts (GND); switch
        // it to ewatrade's before the release reads EAS.
        login: "bun run eas:auth",
        update: {
          preview:
            "bun run eas:update --preview --platform {platforms} --expected-commit {sha}",
          production:
            "bun run eas:update --prod --platform {platforms} --expected-commit {sha}",
        },
        build: {
          // Preview builds wait so the in-app APK download can be published.
          preview:
            "bun run eas:build --preview --platform {platform} --expected-commit {sha} --non-interactive",
          production:
            "bun run eas:build --prod --platform {platform} --expected-commit {sha} --non-interactive --no-wait",
        },
      },
    },
  ],
}
