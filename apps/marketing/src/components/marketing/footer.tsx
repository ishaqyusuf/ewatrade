import { Icon } from "@/components/marketing/icon"
import { Logo, type NavigationProps, SectionLinks } from "./header-links"
import "./header-links.css"

export function Footer({
  home = false,
  startHref,
  loginHref,
  domainSearchEnabled,
}: NavigationProps) {
  return (
    <footer>
      <div className="wrap">
        <h2>
          Ready for your
          <br />
          <em>next sale?</em>
        </h2>
        <a className="cta" href={startHref}>
          Start free <Icon name="arrow-right" size={21} />
        </a>
        <div className="foot">
          <Logo home={home} />
          <SectionLinks
            home={home}
            domainSearchEnabled={domainSearchEnabled}
            footer
          />
          <a href={loginHref}>Sign in</a>
          <a href="/support">Support</a>
          <a href="/contact">Contact</a>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a href="/billing-policy">Billing policy</a>
          <a href="/delete-account">Delete account</a>
        </div>
      </div>
    </footer>
  )
}
