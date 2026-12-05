"use client"
import { DomainSearchSection } from "@/components/domains/domain-search-section"
import { HeaderV15 } from "@/components/marketing/experiences/launch-v4/header-v15"
import { FooterV15 } from "@/components/marketing/experiences/launch-v4/page-sections"
import { useMarketingTheme } from "@/components/marketing/experiences/launch-v4/use-marketing-theme"
import { captureMarketingClick } from "@/lib/marketing-interactions"
import { useEvents } from "@ewatrade/events/client"
import "@/components/marketing/experiences/launch-v4/styles/base.css"
import "@/components/marketing/experiences/launch-v4/styles/product-ui.css"
import "@/components/marketing/experiences/launch-v4/styles/whatsapp-launch.css"
import "@/components/marketing/experiences/launch-v4/styles/sections.css"
import "@/components/marketing/experiences/launch-v4/styles/integration.css"
import "@/components/marketing/experiences/launch-v4/styles/refinements.css"

/** `/domains`: the home page's domain section with the shared header and footer. */
export function DomainsPageView({
  signupEnabled,
  domainSearchEnabled,
}: {
  signupEnabled: boolean
  domainSearchEnabled: boolean
}) {
  const { track } = useEvents()
  const { dark, toggleTheme } = useMarketingTheme()
  return (
    <div
      className="launch-v4 ewm dms-page"
      data-theme={dark ? "dark" : "light"}
      id="top"
      onClickCapture={(event) => captureMarketingClick(track, event.target)}
    >
      <HeaderV15
        signupEnabled={signupEnabled}
        dark={dark}
        onToggleTheme={toggleTheme}
        anchorBase="/"
      />
      <main id="main">
        <DomainSearchSection
          enabled={domainSearchEnabled}
          headingLevel="h1"
          fallback={
            <section className="dms dms-soon">
              <div className="dms-inner">
                <div className="dms-left">
                  <p className="dms-eyebrow">Domains</p>
                  <h1 className="dms-h">Business domains are coming soon.</h1>
                  <p className="dms-lede">
                    Your store already has a free EwaTrade address. You can add
                    your own .com.ng or .com name once domains open.
                  </p>
                  <a className="dms-cta" href="/">
                    Back to EwaTrade
                  </a>
                </div>
              </div>
            </section>
          }
        />
      </main>
      <FooterV15 dark={dark} onToggleTheme={toggleTheme} anchorBase="/" />
    </div>
  )
}
