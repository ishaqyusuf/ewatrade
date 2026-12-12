import { Icon } from "@/components/marketing/icon"
import { PublicPage } from "@/components/marketing/public-page"

export function SupportContactPage() {
  return (
    <PublicPage
      label="Support"
      title={
        <>
          How can we <em>help?</em>
        </>
      }
      intro="For account access, software billing or concerns about misuse of the platform, email the EwaTrade team."
      aside={
        <a className="support-email" href="mailto:support@ewatrade.com">
          support@ewatrade.com <Icon name="arrow-up-right" />
        </a>
      }
    >
      <section>
        <h2>Email support</h2>
        <p>
          Include a short description of the issue and any error reference you
          received. Do not send passwords, one-time codes, full payment card
          details or prescription documents.
        </p>
      </section>
      <section>
        <h2>Orders and services</h2>
        <p>
          For a purchase, delivery, pickup, refund or appointment, contact the
          seller shown in your transaction. EwaTrade support can help with
          access to the platform itself.
        </p>
      </section>
    </PublicPage>
  )
}
