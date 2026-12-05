import { shouldUploadSourceMaps } from "@ewatrade/observability"
import { withSentryConfig } from "@sentry/nextjs"
import type { NextConfig } from "next"
import { resolveStorefrontApiOrigin } from "./src/lib/api-origin"
import { resolveStorefrontAllowedDevOrigins } from "./src/lib/dev-origins"

function getApiOrigin() {
  return resolveStorefrontApiOrigin({
    apiUrl: process.env.API_URL,
    publicApiUrl: process.env.NEXT_PUBLIC_API_URL,
  })
}

const nextConfig: NextConfig = {
  // Performance budget build (scripts/storefront-perf-budget.mjs): builds
  // beside the dev server's `.next` and leaves type checks to `typecheck`.
  ...(process.env.STOREFRONT_PERF_BUILD === "1"
    ? {
        distDir: "../../output/storefront-perf/next",
        typescript: { ignoreBuildErrors: true },
      }
    : {}),
  allowedDevOrigins:
    process.env.NODE_ENV === "production"
      ? undefined
      : resolveStorefrontAllowedDevOrigins(
          process.env.STOREFRONT_ALLOWED_DEV_ORIGINS,
        ),
  reactStrictMode: true,
  // "I've paid" carries an optional 4 MB payment receipt (plus multipart overhead).
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  async rewrites() {
    return [
      {
        source: "/api/trpc/:path*",
        destination: `${getApiOrigin()}/api/trpc/:path*`,
      },
      // Exactly the existing public catalog photo route; the API re-checks review,
      // LIVE publication and Store availability on every request.
      {
        source: "/api/catalog/public/stores/:storeId/photos/:assetId",
        destination: `${getApiOrigin()}/api/catalog/public/stores/:storeId/photos/:assetId`,
      },
      // Live business logo files only (tab icon, header, share card). The API
      // serves just live or retired logos; uploads and previews stay on the
      // dashboard.
      {
        source: "/api/brand/logos/:logoId/:asset",
        destination: `${getApiOrigin()}/api/brand/logos/:logoId/:asset`,
      },
    ]
  },
  transpilePackages: [
    "@ewatrade/storefront-contracts",
    "@ewatrade/storefront-runtime",
    "@ewatrade/storefront-templates",
    "@ewatrade/events",
    "@ewatrade/api",
    "@ewatrade/db",
    "@ewatrade/email",
    "@ewatrade/errors",
    "@ewatrade/jobs",
    "@ewatrade/notifications",
    "@ewatrade/observability",
    "@ewatrade/ui",
    "@ewatrade/utils",
  ],
}

const uploadSourceMaps = shouldUploadSourceMaps({
  authToken: process.env.SENTRY_AUTH_TOKEN,
  deploymentEnvironment: process.env.APP_ENV,
  dsn: process.env.SENTRY_DSN,
  nodeEnvironment: process.env.NODE_ENV,
  organization: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  release: process.env.SENTRY_RELEASE,
})

export default uploadSourceMaps
  ? withSentryConfig(nextConfig, {
      authToken: process.env.SENTRY_AUTH_TOKEN,
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      release: { name: process.env.SENTRY_RELEASE },
      silent: true,
      sourcemaps: { deleteSourcemapsAfterUpload: true },
      widenClientFileUpload: true,
    })
  : nextConfig
