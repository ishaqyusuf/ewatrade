import { DomainLanding } from "@/components/domains/domain-landing"
import { AssistantFab } from "@/components/marketing/assistant/assistant-fab"
import { Footer } from "@/components/marketing/footer"
import { Story } from "@/components/marketing/story"
import { LagoonShell } from "@/components/marketing/theme"
import { getMarketingLinks } from "@/lib/marketing-links"
import { isMarketingSignupEnabled } from "@/lib/marketing-signup"
import { isWebsiteDomainsLaunchApproved } from "@ewatrade/db/website-domains-launch-gate"
import { preload } from "react-dom"

export default function HomePage() {
  const signupEnabled = isMarketingSignupEnabled()
  const domainSearchEnabled = isWebsiteDomainsLaunchApproved()
  const links = getMarketingLinks(signupEnabled)
  for (const name of ["dm", "fraunces"])
    preload(`/lagoon/${name}.woff2`, {
      as: "font",
      type: "font/woff2",
      crossOrigin: "anonymous",
    })
  return (
    <LagoonShell>
      <DomainLanding
        {...links}
        signupEnabled={signupEnabled}
        domainSearchEnabled={domainSearchEnabled}
      />
      <Story startHref={links.startHref} signupEnabled={signupEnabled}>
        <AssistantFab signupEnabled={signupEnabled} />
      </Story>
      <Footer home {...links} domainSearchEnabled={domainSearchEnabled} />
    </LagoonShell>
  )
}
