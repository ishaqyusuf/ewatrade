import { isWebsiteDomainsLaunchApproved } from "@ewatrade/db/website-domains-launch-gate"
import { SignupFlow } from "@ewatrade/onboarding/components/signup/signup-flow"

// Read the domains launch gate per request, not at build time.
export const dynamic = "force-dynamic"

export default function SignupPage() {
  return <SignupFlow domainsEnabled={isWebsiteDomainsLaunchApproved()} />
}
