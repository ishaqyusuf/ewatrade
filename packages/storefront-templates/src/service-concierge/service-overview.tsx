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
} from "@ewatrade/ui"
import type { ReactNode } from "react"
import { ShopfrontIcon } from "../canvas/shopfront-icons"
import {
  SERVICE_OPTION_SEARCH_THRESHOLD,
  ServiceOptionPicker,
} from "../shared/service-option-picker"
import { NO_BOOKING_LINE, itemPriceLabel } from "./price"
import { SelectionSummary } from "./selection-summary"
import type { ConciergeCollection } from "./use-concierge"
import { ConciergeArtwork } from "./waveform"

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
        <div className="sc-cover" key={service.id}>
          <ConciergeArtwork
            slot="feature"
            item={service}
            index={state.services.indexOf(service)}
            optionPhotoUrl={
              selected.length === 1
                ? service.options.find((o) => o.id === selected[0])?.photoUrl
                : undefined
            }
          />
        </div>
        <CardHeader>
          {enquiryHeading && <div className="sc-enquiry">{enquiryHeading}</div>}
          <div className="sc-title">
            <CardTitle id={`${ids}-overview`}>{service.name}</CardTitle>
            <Button
              aria-label="Service details"
              variant="link"
              render={
                // biome-ignore lint/a11y/useAnchorContent: Button renders its visible children into this anchor.
                <a href={storefrontItemHref(service.id)} />
              }
              onClick={(event) =>
                handleStorefrontItemClick(event, () => setDetailId(service.id))
              }
            >
              Details
            </Button>
          </div>
          {service.description && (
            <CardDescription>{service.description}</CardDescription>
          )}
        </CardHeader>
        <CardContent className="sc-overview-body">
          {!service.options.length && (
            <p className="sc-price">{itemPriceLabel(service)}</p>
          )}
          {service.options.length ? (
            <>
              <ServiceOptionPicker
                key={service.id}
                options={service.options}
                value={selected}
                onChange={(next) => choose(service, next)}
                disabled={action.busy}
              />
              {(!selected.length ||
                service.options.length >= SERVICE_OPTION_SEARCH_THRESHOLD ||
                (canRequest && !request)) && (
                <SelectionSummary
                  service={service}
                  ids={selected}
                  blocked={canRequest && !!selected.length && !request}
                />
              )}
            </>
          ) : null}
          {!canRequest && (
            <p className="tf-help">
              Online quote requests are unavailable for this service. Contact{" "}
              {business.name} to confirm the price.
            </p>
          )}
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
              Request a quote <ShopfrontIcon name="arrow" />
            </Button>
          ) : null}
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
