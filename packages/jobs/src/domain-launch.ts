import { isWebsiteDomainsLaunchApproved } from "@ewatrade/db/website-domains-launch-gate"

// Share the API's profile, approval and environment checks.
export function domainJobsApproved(
  env: Record<string, string | undefined> = process.env,
) {
  return isWebsiteDomainsLaunchApproved(env)
}
