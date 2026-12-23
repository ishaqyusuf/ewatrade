import { isWebsiteDomainsLaunchApproved } from "@ewatrade/db/website-domains-launch-gate"

// Trigger calls the API's prod profile "production". Keep all approval checks.
export function domainJobsApproved(
  env: Record<string, string | undefined> = process.env,
) {
  return isWebsiteDomainsLaunchApproved({
    APP_ENV: env.APP_ENV,
    NODE_ENV: env.NODE_ENV,
    DEV_PROFILE:
      env.APP_ENV === "production" && env.DEV_PROFILE === "production"
        ? "prod"
        : env.DEV_PROFILE,
    WEBSITE_DOMAINS_LAUNCH_APPROVED: env.WEBSITE_DOMAINS_LAUNCH_APPROVED,
  })
}
