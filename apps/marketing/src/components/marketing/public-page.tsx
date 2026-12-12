import { getMarketingLinks } from "@/lib/marketing-links"
import { isMarketingSignupEnabled } from "@/lib/marketing-signup"
import { isWebsiteDomainsLaunchApproved } from "@ewatrade/db/website-domains-launch-gate"
import type { ReactNode } from "react"
import { Footer } from "./footer"
import { Header } from "./header"
import { LagoonShell } from "./theme"
import "./public-page.css"

export function PublicPage({
  label,
  title,
  intro,
  aside,
  children,
}: {
  label: string
  title: ReactNode
  intro?: ReactNode
  aside?: ReactNode
  children?: ReactNode
}) {
  const links = {
    ...getMarketingLinks(isMarketingSignupEnabled()),
    domainSearchEnabled: isWebsiteDomainsLaunchApproved(),
  }
  return (
    <LagoonShell>
      <Header {...links} />
      <main className="public-page wrap">
        <div className="public-heading">
          <a href="/">EwaTrade home</a>
          <span aria-hidden="true"> / </span>
          {label}
        </div>
        <h1>{title}</h1>
        {intro && <div className="public-lede">{intro}</div>}
        {children && (
          <div className="public-content">
            <aside>{aside}</aside>
            <div className="public-copy">{children}</div>
          </div>
        )}
      </main>
      <Footer {...links} />
    </LagoonShell>
  )
}
