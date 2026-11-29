"use client"

import type { PublicCatalogItem } from "@ewatrade/storefront-contracts"
import {
  handleStorefrontItemClick,
  storefrontItemHref,
} from "@ewatrade/storefront-runtime/links"
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Separator,
} from "@ewatrade/ui"
import type { ReactNode } from "react"
import { ServiceOptionPicker } from "../shared/service-option-picker"
import { NO_BOOKING_LINE, itemPriceLabel } from "./price"
import { SelectionSummary } from "./selection-summary"
import type { ConciergeCollection } from "./use-concierge"

/** The quote card beside the picker: facts, option picks, what happens next, and the actions. */
export function ServiceOverview({
  state,
  service,
  enquiryHeading,
}: {
  state: ConciergeCollection
  service: PublicCatalogItem
  enquiryHeading: ReactNode
}) {
  const {
    ids,
    business,
    action,
    selected,
    choose,
    canRequest,
    request,
    enquiry,
    noticeFor,
    setNoticeFor,
    noticeKey,
    setDetailId,
  } = state
  return (
    <aside className="sc-overview" aria-labelledby={`${ids}-overview`}>
      <Card>
        <CardHeader>
          <CardTitle id={`${ids}-overview`}>{enquiryHeading}</CardTitle>
          <CardDescription>
            {business.name} uses this to agree the work and the final price with
            you.
          </CardDescription>
        </CardHeader>
        <CardContent className="sc-overview-body">
          <dl className="sc-facts">
            <div>
              <dt>Service</dt>
              <dd>{service.name}</dd>
            </div>
            {service.options.length ? null : (
              <div>
                <dt>Listed price</dt>
                <dd>{itemPriceLabel(service)}</dd>
              </div>
            )}
          </dl>
          {service.options.length ? (
            <>
              <ServiceOptionPicker
                key={service.id}
                options={service.options}
                value={selected}
                onChange={(next) => choose(service, next)}
                disabled={action.busy}
              />
              <SelectionSummary
                service={service}
                ids={selected}
                blocked={canRequest && !!selected.length && !request}
              />
            </>
          ) : null}
          <Separator />
          <section className="sc-next" aria-labelledby={`${ids}-next`}>
            <h3 id={`${ids}-next`}>
              {canRequest ? "After you continue" : "Before you request"}
            </h3>
            {canRequest ? (
              <ol>
                <li>
                  The request form opens with this service and every option you
                  chose.
                </li>
                <li>You add your name and contact details there.</li>
                <li>
                  {business.name} contacts you to agree the work and the final
                  price.
                </li>
              </ol>
            ) : (
              <p>
                Online quote requests are unavailable for this service. Contact{" "}
                {business.name} to agree the work and the final price.
              </p>
            )}
          </section>
        </CardContent>
        <CardFooter className="sc-overview-actions">
          {canRequest ? (
            <Button
              size="lg"
              disabled={action.busy || !request}
              onClick={() => {
                if (!request) return
                setNoticeFor(noticeKey(service))
                void action.run(request)
              }}
            >
              Request a quote
            </Button>
          ) : null}
          <Button
            size="lg"
            variant="outline"
            render={
              // biome-ignore lint/a11y/useAnchorContent: Button renders its visible children into this anchor.
              <a href={storefrontItemHref(service.id)} />
            }
            onClick={(event) =>
              handleStorefrontItemClick(event, () => setDetailId(service.id))
            }
          >
            Service details
          </Button>
          {!canRequest && enquiry ? (
            <Button
              size="lg"
              variant="outline"
              disabled={action.busy}
              onClick={() => {
                setNoticeFor(noticeKey(service))
                void action.run(enquiry)
              }}
            >
              Ask about this service
            </Button>
          ) : null}
          {!canRequest &&
          !enquiry &&
          action.allowed({ type: "openConversation" }) ? (
            <Button
              size="lg"
              variant="outline"
              disabled={action.busy}
              onClick={() => {
                setNoticeFor(noticeKey(service))
                void action.run({ type: "openConversation" })
              }}
            >
              Message business
            </Button>
          ) : null}
          {canRequest ? <p className="tf-help">{NO_BOOKING_LINE}</p> : null}
        </CardFooter>
      </Card>
      {action.notice && noticeFor === noticeKey(service) ? (
        <output className="sc-notice" key={noticeFor}>
          {action.notice}
        </output>
      ) : null}
    </aside>
  )
}
