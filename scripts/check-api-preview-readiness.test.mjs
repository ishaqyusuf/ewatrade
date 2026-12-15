import { afterEach, expect, test } from "bun:test"
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { inspectApiPreviewReadiness } from "./check-api-preview-readiness.mjs"

const roots = []
const development =
  "postgresql://user:local@ep-development.us-east-2.aws.neon.tech/neondb"
const production =
  "postgresql://user:prod@ep-production.us-east-2.aws.neon.tech/neondb"
const preview =
  "postgresql://user:preview@ep-preview.us-east-2.aws.neon.tech/neondb"

function fixture(previewDatabase = preview) {
  const root = mkdtempSync(path.join(tmpdir(), "ewatrade-api-preview-"))
  roots.push(root)
  mkdirSync(path.join(root, "apps/api/.vercel"), { recursive: true })
  writeFileSync(
    path.join(root, ".env.local"),
    `EWATRADE_DATABASE_URL=${development}\n`,
  )
  writeFileSync(
    path.join(root, ".env.production"),
    `EWATRADE_DATABASE_URL=${production}\n`,
  )
  writeFileSync(
    path.join(root, ".env.preview"),
    [
      `EWATRADE_DATABASE_URL=${previewDatabase}`,
      "APP_ENV=preview",
      "BETTER_AUTH_SECRET=preview-only-secret",
      "BETTER_AUTH_URL=https://preview-api.example.test",
      "ALLOWED_API_ORIGINS=https://preview.example.test",
      "QA_POLICY_URL=https://oversight.example.test/api/qa-policy/v1/ewatrade",
      "QA_POLICY_READ_KEY=preview-policy-reader-at-least-32-characters",
      "QA_ACCELERATOR_SECRET=preview-qa-signing-secret-at-least-32-characters",
      "QA_ACCELERATOR_ALLOWED_ORIGINS=https://preview.example.test",
      'EMAIL_QA_DOMAIN_ROUTES={"example.qa.test":"tester@example.com"}',
      "ACCOUNT_PRIVACY_PROCESSING_ENABLED=false",
      "ACCOUNT_PRIVACY_MEMBERSHIP_PROCESSING_ENABLED=false",
      "ACCOUNT_PRIVACY_CONVERSATION_ACCESS_PROCESSING_ENABLED=false",
      "ACCOUNT_PRIVACY_CONVERSATION_OUTCOME_PROCESSING_ENABLED=false",
      "ACCOUNT_PRIVACY_COMPLETION_ENABLED=false",
      "QA_MESSAGING_TEST_ADAPTER_ENABLED=false",
      "STORE_BILLING_ENABLED=false",
      "PLAY_REFUND_REVIEW_INTAKE_ENABLED=false",
      "PLAY_REFUND_REVIEW_SUBMISSION_ENABLED=false",
      "PLAY_REFUND_REVIEW_ALERTS_ENABLED=false",
      "PLAY_REFUND_REVIEW_ACK_ENABLED=false",
      "PRESCRIPTION_COMMERCE_LAUNCH_APPROVED=false",
    ].join("\n"),
  )
  writeFileSync(
    path.join(root, "apps/api/.vercel/project.json"),
    JSON.stringify({
      projectName: "ewatrade-api",
      projectId: "prj_ykC8ltJlPgEuFN90CQhFpC5uC3Vh",
      orgId: "team_BV5rgKHJH4fMyFL1YfscZIZK",
    }),
  )
  return root
}

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true })
})

test("accepts an isolated Neon Preview profile and exact API project link", () => {
  expect(inspectApiPreviewReadiness(fixture())).toEqual([])
})

test("rejects enabled conversation outcome processing in Preview", () => {
  const root = fixture()
  const previewPath = path.join(root, ".env.preview")
  const profile = readFileSync(previewPath, "utf8")
  writeFileSync(
    previewPath,
    profile.replace(
      "ACCOUNT_PRIVACY_CONVERSATION_OUTCOME_PROCESSING_ENABLED=false",
      "ACCOUNT_PRIVACY_CONVERSATION_OUTCOME_PROCESSING_ENABLED=true",
    ),
  )
  expect(inspectApiPreviewReadiness(root)).toContain(
    "ACCOUNT_PRIVACY_CONVERSATION_OUTCOME_PROCESSING_ENABLED_NOT_DISABLED",
  )
})

test("requires the bounded central QA policy reader in Preview", () => {
  const root = fixture()
  const previewPath = path.join(root, ".env.preview")
  const profile = readFileSync(previewPath, "utf8")
  writeFileSync(
    previewPath,
    profile.replace(
      "QA_POLICY_READ_KEY=preview-policy-reader-at-least-32-characters",
      "QA_TOOLS_ENABLED=false",
    ),
  )
  expect(inspectApiPreviewReadiness(root)).toContain(
    "QA_POLICY_READ_KEY_MISSING_OR_SHORT",
  )
})

test("rejects a Preview profile pointed at development through a pooled hostname", () => {
  const root = fixture(
    development.replace("ep-development.", "ep-development-pooler."),
  )
  expect(inspectApiPreviewReadiness(root)).toContain(
    "PREVIEW_DATABASE_MATCHES_DEVELOPMENT",
  )
})

test("rejects a Preview profile pointed at production", () => {
  expect(inspectApiPreviewReadiness(fixture(production))).toContain(
    "PREVIEW_DATABASE_MATCHES_PRODUCTION",
  )
})

test("rejects a reused production auth secret", () => {
  const root = fixture()
  writeFileSync(
    path.join(root, ".env.production"),
    `EWATRADE_DATABASE_URL=${production}\nBETTER_AUTH_SECRET=preview-only-secret\n`,
  )
  expect(inspectApiPreviewReadiness(root)).toContain(
    "PREVIEW_AUTH_SECRET_MATCHES_PRODUCTION",
  )
})

test("fails closed when the profile is missing", () => {
  const root = fixture()
  rmSync(path.join(root, ".env.preview"))
  expect(inspectApiPreviewReadiness(root)).toContain("PREVIEW_PROFILE_MISSING")
})

test("rejects enabled account-deletion processing and a wrong project link", () => {
  const root = fixture()
  writeFileSync(
    path.join(root, ".env.preview"),
    [
      `EWATRADE_DATABASE_URL=${preview}`,
      "APP_ENV=preview",
      "BETTER_AUTH_SECRET=preview-only-secret",
      "BETTER_AUTH_URL=https://preview-api.example.test",
      "ALLOWED_API_ORIGINS=https://preview.example.test",
      "QA_POLICY_URL=https://oversight.example.test/api/qa-policy/v1/ewatrade",
      "QA_POLICY_READ_KEY=preview-policy-reader-at-least-32-characters",
      "QA_ACCELERATOR_SECRET=preview-qa-signing-secret-at-least-32-characters",
      "QA_ACCELERATOR_ALLOWED_ORIGINS=https://preview.example.test",
      'EMAIL_QA_DOMAIN_ROUTES={"example.qa.test":"tester@example.com"}',
      "ACCOUNT_PRIVACY_PROCESSING_ENABLED=true",
      "ACCOUNT_PRIVACY_MEMBERSHIP_PROCESSING_ENABLED=false",
      "ACCOUNT_PRIVACY_CONVERSATION_ACCESS_PROCESSING_ENABLED=false",
      "ACCOUNT_PRIVACY_CONVERSATION_OUTCOME_PROCESSING_ENABLED=false",
      "ACCOUNT_PRIVACY_COMPLETION_ENABLED=false",
      "QA_MESSAGING_TEST_ADAPTER_ENABLED=false",
      "STORE_BILLING_ENABLED=false",
      "PLAY_REFUND_REVIEW_INTAKE_ENABLED=false",
      "PLAY_REFUND_REVIEW_SUBMISSION_ENABLED=false",
      "PLAY_REFUND_REVIEW_ALERTS_ENABLED=false",
      "PLAY_REFUND_REVIEW_ACK_ENABLED=false",
      "PRESCRIPTION_COMMERCE_LAUNCH_APPROVED=false",
    ].join("\n"),
  )
  writeFileSync(
    path.join(root, "apps/api/.vercel/project.json"),
    JSON.stringify({
      projectName: "ewatrade-marketing",
      projectId: "wrong",
      orgId: "team-test",
    }),
  )
  expect(inspectApiPreviewReadiness(root)).toEqual([
    "ACCOUNT_PRIVACY_PROCESSING_ENABLED_NOT_DISABLED",
    "API_PROJECT_LINK_MISMATCH",
  ])
})

test("rejects unguarded billing, review intake, pharmacy and deletion completion", () => {
  const root = fixture()
  const previewPath = path.join(root, ".env.preview")
  const original = readFileSync(previewPath, "utf8")
  const gated = [
    "STORE_BILLING_ENABLED",
    "PLAY_REFUND_REVIEW_INTAKE_ENABLED",
    "PLAY_REFUND_REVIEW_SUBMISSION_ENABLED",
    "PLAY_REFUND_REVIEW_ALERTS_ENABLED",
    "PLAY_REFUND_REVIEW_ACK_ENABLED",
    "PRESCRIPTION_COMMERCE_LAUNCH_APPROVED",
    "ACCOUNT_PRIVACY_COMPLETION_ENABLED",
  ]
  writeFileSync(
    previewPath,
    gated.reduce(
      (text, key) => text.replace(`${key}=false`, `${key}=true`),
      original,
    ),
  )
  expect(inspectApiPreviewReadiness(root)).toEqual([
    "ACCOUNT_PRIVACY_COMPLETION_ENABLED_NOT_DISABLED",
    "PREVIEW_BILLING_SANDBOX_INVALID",
    ...gated.slice(1, -1).map((key) => `${key}_NOT_DISABLED`),
  ])
})

test("requires exact HTTPS auth and CORS origins", () => {
  const root = fixture()
  const previewPath = path.join(root, ".env.preview")
  const original = readFileSync(previewPath, "utf8")
  writeFileSync(
    previewPath,
    original
      .replace(
        "BETTER_AUTH_URL=https://preview-api.example.test",
        "BETTER_AUTH_URL=http://preview-api.example.test/auth",
      )
      .replace(
        "ALLOWED_API_ORIGINS=https://preview.example.test",
        "ALLOWED_API_ORIGINS=https://preview.example.test,https://*.example.test",
      ),
  )
  expect(inspectApiPreviewReadiness(root)).toEqual([
    "PREVIEW_AUTH_URL_INVALID",
    "PREVIEW_ALLOWED_ORIGINS_INVALID",
  ])
})

test("rejects reuse of the production auth origin", () => {
  const root = fixture()
  writeFileSync(
    path.join(root, ".env.production"),
    `EWATRADE_DATABASE_URL=${production}\nBETTER_AUTH_URL=https://preview-api.example.test\n`,
  )
  expect(inspectApiPreviewReadiness(root)).toContain(
    "PREVIEW_AUTH_URL_MATCHES_PRODUCTION",
  )
})

test("only the isolated owner sandbox may enable Preview billing", () => {
  const root = fixture()
  const file = path.join(root, ".env.preview")
  const base = readFileSync(file, "utf8").replace(
    "STORE_BILLING_ENABLED=false",
    "STORE_BILLING_ENABLED=true",
  )
  const products = JSON.parse(
    readFileSync(
      new URL(
        "../docs/billing/native-preview-subscription-products.json",
        import.meta.url,
      ),
      "utf8",
    ),
  )
  const sandbox = {
    DEV_PROFILE: "preview",
    STORE_BILLING_ENVIRONMENT: "sandbox",
    OWNER_BILLING_ENABLED: "true",
    STORE_BILLING_PRODUCTION_CHECKOUT_ENABLED: "false",
    APP_STORE_REVIEW_SANDBOX_ENABLED: "false",
    PLAY_PACKAGE_NAME: "com.ewatrade.app",
    PLAY_NOTIFICATION_AUDIENCE:
      "https://preview-api.ewatrade.com/webhooks/store/google",
    PLAY_NOTIFICATION_SERVICE_EMAIL:
      "ewatrade-play-preview-rtdn@ewatrade-mobile-retail-ops.iam.gserviceaccount.com",
    STORE_SUBSCRIPTION_PRODUCTS: JSON.stringify(products),
  }
  const inspect = (override = {}) => {
    writeFileSync(
      file,
      [
        base,
        ...Object.entries({ ...sandbox, ...override }).map(
          ([key, value]) => `${key}=${value}`,
        ),
      ].join("\n"),
    )
    return inspectApiPreviewReadiness(root)
  }
  expect(inspect()).toEqual([])
  for (const key of Object.keys(sandbox)) {
    expect(inspect({ [key]: "" })).toContain("PREVIEW_BILLING_SANDBOX_INVALID")
  }
  for (const override of [
    { DEV_PROFILE: "production" },
    { STORE_BILLING_ENVIRONMENT: "production" },
    { STORE_BILLING_PRODUCTION_CHECKOUT_ENABLED: "true" },
    { APP_STORE_REVIEW_SANDBOX_ENABLED: "true" },
    { PLAY_REFUND_REVIEW_PRODUCTION_SUBMISSION_ENABLED: "true" },
    {
      PLAY_NOTIFICATION_AUDIENCE:
        "https://api.ewatrade.com/webhooks/store/google",
    },
    {
      PLAY_NOTIFICATION_SERVICE_EMAIL: "other@example.iam.gserviceaccount.com",
    },
    { PLAY_PACKAGE_NAME: "com.ewatrade.preview" },
    { STORE_SUBSCRIPTION_PRODUCTS: "invalid" },
    {
      STORE_SUBSCRIPTION_PRODUCTS: JSON.stringify([
        ...products.slice(1),
        products[1],
      ]),
    },
  ])
    expect(inspect(override)).toContain("PREVIEW_BILLING_SANDBOX_INVALID")
  expect(inspect({ PLAY_REFUND_REVIEW_INTAKE_ENABLED: "true" })).toContain(
    "PLAY_REFUND_REVIEW_INTAKE_ENABLED_NOT_DISABLED",
  )
})
