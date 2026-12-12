import { DomainsPageView } from "@/components/domains/domains-page-view"
import { getMarketingLinks } from "@/lib/marketing-links"
import { isMarketingSignupEnabled } from "@/lib/marketing-signup"
import { isWebsiteDomainsLaunchApproved } from "@ewatrade/db/website-domains-launch-gate"
import type { Metadata } from "next"

// Static: the launch gate and signup gate are read at build time, like the
// home page. Only the search itself runs on the client (domainSearch.search).
export function generateMetadata(): Metadata {
  const launched = isWebsiteDomainsLaunchApproved()
  return {
    title: "Secure your business domain | EwaTrade",
    description:
      "Check .com.ng and .com for your business name, see your store at that address, and pay for the domain after you set up your store.",
    alternates: { canonical: "/domains" },
    robots: { index: launched, follow: true },
  }
}

export default function DomainsPage() {
  const signupEnabled = isMarketingSignupEnabled()
  return (
    <DomainsPageView
      signupEnabled={signupEnabled}
      {...getMarketingLinks(signupEnabled)}
      domainSearchEnabled={isWebsiteDomainsLaunchApproved()}
    />
  )
}
