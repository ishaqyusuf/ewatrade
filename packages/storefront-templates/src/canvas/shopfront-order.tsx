"use client"

import { Button, FieldLabel, RadioGroup, RadioGroupItem } from "@ewatrade/ui"

import {
  bagTotals,
  formatMoney,
  itemSoldOut,
  stepQuantity,
} from "@ewatrade/storefront-runtime/commerce/model"
import { CommerceLink } from "@ewatrade/storefront-runtime/commerce/navigation"
import { useOptionalStorefrontCommerce } from "@ewatrade/storefront-runtime/commerce/provider"
import {
  handleStorefrontItemClick,
  orderWhatsAppUrl,
  productWhatsAppUrl,
  storefrontItemHref,
} from "@ewatrade/storefront-runtime/links"
import { formatStorefrontItemPrice } from "@ewatrade/storefront-runtime/primitives"
import {
  useStorefrontCatalog,
  useStorefrontContact,
  useStorefrontContext,
  useStorefrontTheme,
} from "@ewatrade/storefront-runtime/react"
import { useEffect, useRef, useState } from "react"
import type { PublicCatalogItem } from "../../../storefront-contracts/src/resources"
import { useCommerceDetail } from "../shared/commerce-detail"
import { CommerceItemDialog } from "../shared/commerce-item-dialog"
import { quickAddLine, quickAddOption } from "../shared/quick-add"
import type { StoreFacts } from "../shared/store-facts"
import {
  WhatsAppLink,
  shopfrontThemeStyle,
  useShopfrontEnquiry,
} from "./shopfront"
import { ShopfrontIcon } from "./shopfront-icons"

const soldOut = (item: PublicCatalogItem) =>
  item.availability === "OUT_OF_STOCK" || itemSoldOut(item)

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`

/**
 * Workshop store-shape 02 "Shop in the hero": an Empty or Tiny store is shopped
 * from one card beside its name. Products get + / quantity steppers, a running
 * total and the store's real next step (a WhatsApp order draft, the order
 * request bag, or both); a services-only store gets a Book a service picker
 * that opens the existing service request flow. The card owns the ?item=
 * detail dialog, since no grid sits beside it.
 */
export function ShopfrontOrderCard({
  facts,
  domain,
  syncUrl,
}: {
  facts: StoreFacts
  domain: string
  syncUrl: boolean
}) {
  const catalog = useStorefrontCatalog()
  const { mode } = useStorefrontContext()
  const theme = useStorefrontTheme()
  const detail = useCommerceDetail({
    domain,
    initial: catalog.highlightedItem,
    history: syncUrl ? "push" : "none",
  })
  const body = !facts.total ? (
    <EmptyCard domain={domain} />
  ) : facts.servicesOnly ? (
    <ServicePicker facts={facts} domain={domain} detail={detail} />
  ) : (
    <OrderList facts={facts} domain={domain} detail={detail} />
  )
  return (
    <>
      {body}
      {facts.total ? (
        <CommerceItemDialog
          quantityPicker
          detail={detail}
          domain={domain}
          mode={mode}
          className="cv-shopfront cv-sf-detail"
          style={shopfrontThemeStyle(theme)}
        />
      ) : null}
    </>
  )
}

type Detail = ReturnType<typeof useCommerceDetail>

function EmptyCard({ domain }: { domain: string }) {
  const { business } = useStorefrontContext()
  const { enquiryHref } = useShopfrontEnquiry(domain)
  return (
    <div className="cv-order cv-order-empty">
      <span className="cv-empty-icon" aria-hidden="true">
        <ShopfrontIcon name="bag" />
      </span>
      <h2>First products are on the way</h2>
      <p>
        {enquiryHref
          ? "Message us to hear what's coming and when."
          : `Check back soon for new pieces from ${business.name}.`}
      </p>
      {enquiryHref ? (
        <WhatsAppLink
          href={enquiryHref}
          className="cv-btn cv-btn-solid cv-wide"
          label="Ask what's coming on WhatsApp"
        >
          Ask what's coming
        </WhatsAppLink>
      ) : null}
    </div>
  )
}

function OrderHead({ title, facts }: { title: string; facts: StoreFacts }) {
  return (
    <div className="cv-order-head">
      <h2>{title}</h2>
      {facts.fulfilment.label ? <span>{facts.fulfilment.label}</span> : null}
    </div>
  )
}

function ItemName({
  item,
  detail,
  meta,
}: { item: PublicCatalogItem; detail: Detail; meta: string | null }) {
  return (
    <a
      className="cv-order-name"
      href={storefrontItemHref(item.id)}
      onClick={(event) =>
        handleStorefrontItemClick(event, () =>
          detail.open(item, event.currentTarget),
        )
      }
    >
      <strong>{item.name}</strong>
      {meta ? <small>{meta}</small> : null}
    </a>
  )
}

function itemMeta(item: PublicCatalogItem) {
  if (item.options.length > 1) return `${item.options.length} options`
  return item.options[0]?.unit?.label ?? null
}

function priceText(item: PublicCatalogItem, chat: boolean) {
  return item.priceMinor === null
    ? chat
      ? "Ask for price"
      : "Price not listed"
    : formatStorefrontItemPrice(
        item.priceMinor,
        item.currencyCode,
        item.isFromPrice,
      )
}

function OrderList({
  facts,
  domain,
  detail,
}: { facts: StoreFacts; domain: string; detail: Detail }) {
  const catalog = useStorefrontCatalog()
  const contact = useStorefrontContact()
  const { currencyCode } = useStorefrontContext()
  const commerce = useOptionalStorefrontCommerce()
  const { enquiryHref } = useShopfrontEnquiry(domain)
  const ordering = !!commerce?.ordering
  // Without order requests the picks only shape a WhatsApp draft, so they stay on this page.
  const [local, setLocal] = useState<Record<string, number>>({})
  const list = useRef<HTMLUListElement>(null)
  const focusNext = useRef<string | null>(null)
  useEffect(() => {
    if (!focusNext.current) return
    list.current
      ?.querySelector<HTMLElement>(`[data-step="${focusNext.current}"]`)
      ?.focus()
    focusNext.current = null
  })
  const chat = facts.channels.whatsapp || facts.channels.chat
  const sold = facts.allSoldOut
  const bagLine = (item: PublicCatalogItem) => {
    const option = quickAddOption(item)
    return option
      ? commerce?.bag.lines.find((line) => line.offeringId === option.id)
      : undefined
  }
  const quantity = (item: PublicCatalogItem) =>
    ordering ? (bagLine(item)?.quantity ?? "") : String(local[item.id] ?? "")
  const change = (item: PublicCatalogItem, direction: 1 | -1) => {
    const before = quantity(item)
    if (ordering && commerce) {
      const option = quickAddOption(item)
      if (!option) return
      const line = bagLine(item)
      if (!line) {
        if (direction === 1) commerce.addToBag(quickAddLine(item, option))
      } else if (direction === -1 && Number(line.quantity) <= 1)
        commerce.removeLine(line.offeringId)
      else
        commerce.setQuantity(
          line.offeringId,
          stepQuantity(line.quantity, direction, line.scale),
        )
    } else
      setLocal((current) => {
        const next = Math.max(
          0,
          Math.min(999, (current[item.id] ?? 0) + direction),
        )
        const { [item.id]: _removed, ...rest } = current
        return next ? { ...rest, [item.id]: next } : rest
      })
    // The control under the finger changes shape at 0 ↔ 1: keep focus on it.
    if (!before && direction === 1) focusNext.current = `${item.id}:inc`
    else if (direction === -1 && Number(before) <= 1)
      focusNext.current = `${item.id}:add`
  }
  const steppable = (item: PublicCatalogItem) =>
    item.kind === "PRODUCT" &&
    !soldOut(item) &&
    (ordering
      ? item.options.length <= 1 && !!quickAddOption(item)
      : facts.channels.whatsapp && item.options.length <= 1)
  // Picks of this card, in catalog order, for the total and the WhatsApp draft.
  const picks = catalog.items.flatMap((item) => {
    const value = quantity(item)
    return value && Number(value) > 0 ? [{ item, quantity: value }] : []
  })
  const lines = ordering && commerce ? commerce.bag.lines : []
  const totals = ordering
    ? bagTotals(lines)
    : {
        subtotal: picks.reduce(
          (sum, pick) =>
            sum + (pick.item.priceMinor ?? 0) * Number(pick.quantity),
          0,
        ),
        complete: picks.every((pick) => pick.item.priceMinor !== null),
        count: picks.length,
      }
  const units = (ordering ? lines : picks).reduce(
    (sum, entry) => sum + Number(entry.quantity),
    0,
  )
  const count = Number.isInteger(units) ? units : totals.count
  const currency =
    lines[0]?.currencyCode ?? picks[0]?.item.currencyCode ?? currencyCode
  const total = totals.complete ? formatMoney(totals.subtotal, currency) : null
  const draftLines = ordering
    ? lines.map((line) => ({
        name: line.optionName
          ? `${line.itemName} (${line.optionName})`
          : line.itemName,
        quantity: line.quantity,
      }))
    : picks.map((pick) => ({ name: pick.item.name, quantity: pick.quantity }))
  const whatsappHref =
    enquiryHref && draftLines.length
      ? (orderWhatsAppUrl(
          contact.whatsAppPhone,
          draftLines,
          `https://${domain}/`,
          total,
        ) ?? enquiryHref)
      : enquiryHref
  return (
    <div className="cv-order">
      <OrderHead title="Order" facts={facts} />
      <ul className="cv-order-list" ref={list}>
        {catalog.items.map((item) => {
          const value = quantity(item)
          const request =
            item.kind === "SERVICE" &&
            !!item.options[0] &&
            detail.action.allowed({
              type: "openServiceRequest",
              itemId: item.id,
              offeringId: item.options[0].id,
            })
          return (
            <li
              key={item.id}
              className={value ? "cv-on" : undefined}
              data-sold={sold || soldOut(item) || undefined}
            >
              <ItemName item={item} detail={detail} meta={itemMeta(item)} />
              <span className="cv-order-price">{priceText(item, chat)}</span>
              {sold ? null : soldOut(item) ? (
                <span className="cv-sold">Sold out</span>
              ) : request ? (
                <Button
                  variant="outline"
                  type="button"
                  className="cv-btn cv-btn-line cv-order-cta"
                  aria-label={`Request ${item.name}`}
                  onClick={(event) => detail.open(item, event.currentTarget)}
                >
                  Request
                </Button>
              ) : item.kind === "PRODUCT" &&
                item.options.length > 1 &&
                (ordering || facts.channels.whatsapp) ? (
                <Button
                  variant="outline"
                  type="button"
                  className="cv-btn cv-btn-line cv-order-cta"
                  aria-label={`Choose options for ${item.name}`}
                  onClick={(event) => detail.open(item, event.currentTarget)}
                >
                  Choose
                </Button>
              ) : steppable(item) ? (
                value ? (
                  <fieldset className="cv-step">
                    <legend className="cv-sr">{`${item.name} quantity`}</legend>
                    <Button
                      variant="ghost"
                      size="icon"
                      type="button"
                      aria-label={`Remove one ${item.name}`}
                      data-step={`${item.id}:dec`}
                      onClick={() => change(item, -1)}
                    >
                      <ShopfrontIcon name="minus" />
                    </Button>
                    <output aria-live="polite">{value}</output>
                    <Button
                      variant="ghost"
                      size="icon"
                      type="button"
                      aria-label={`Add one more ${item.name}`}
                      data-step={`${item.id}:inc`}
                      onClick={() => change(item, 1)}
                    >
                      <ShopfrontIcon name="plus" />
                    </Button>
                  </fieldset>
                ) : (
                  <Button
                    variant="ghost"
                    size="icon"
                    type="button"
                    className="cv-add"
                    aria-label={`Add ${item.name}`}
                    data-step={`${item.id}:add`}
                    onClick={() => change(item, 1)}
                  >
                    <ShopfrontIcon name="plus" />
                  </Button>
                )
              ) : null}
            </li>
          )
        })}
      </ul>
      {catalog.hasHiddenItems ? (
        <p className="tf-help">A selection of this shop’s items is shown.</p>
      ) : null}
      {sold || (!whatsappHref && !ordering) ? null : (
        <div className="cv-order-foot">
          {count ? (
            <p className="cv-total">
              <span>{plural(count, "item", "items")}</span>
              <strong>{total ?? "To confirm"}</strong>
            </p>
          ) : null}
          {whatsappHref ? (
            <WhatsAppLink
              href={whatsappHref}
              className="cv-btn cv-btn-solid cv-wide"
              label="Order on WhatsApp"
            >
              Order on WhatsApp
            </WhatsAppLink>
          ) : null}
          {ordering && commerce ? (
            lines.length ? (
              <CommerceLink
                className={`cv-btn ${whatsappHref ? "cv-btn-line" : "cv-btn-solid"} cv-wide`}
                href={commerce.href("/checkout")}
              >
                Send an order
              </CommerceLink>
            ) : (
              <Button
                variant="outline"
                type="button"
                className={`cv-btn ${whatsappHref ? "cv-btn-line" : "cv-btn-solid"} cv-wide`}
                disabled
              >
                Send an order
              </Button>
            )
          ) : null}
        </div>
      )}
    </div>
  )
}

function ServicePicker({
  facts,
  domain,
  detail,
}: { facts: StoreFacts; domain: string; detail: Detail }) {
  const catalog = useStorefrontCatalog()
  const contact = useStorefrontContact()
  const { mode } = useStorefrontContext()
  const { enquiryHref } = useShopfrontEnquiry(domain)
  const [picked, setPicked] = useState<string | null>(null)
  const item = catalog.items.find((entry) => entry.id === picked) ?? null
  const chat = facts.channels.whatsapp || facts.channels.chat
  const offeringId = item?.options.length === 1 ? item.options[0]?.id : null
  const request =
    item && offeringId
      ? {
          type: "openServiceRequest" as const,
          itemId: item.id,
          offeringId,
        }
      : null
  const direct = !!request && detail.action.allowed(request)
  const askHref =
    item && enquiryHref && mode === "live"
      ? (productWhatsAppUrl(
          contact.whatsAppPhone,
          item.name,
          `https://${domain}${storefrontItemHref(item.id)}`,
        ) ?? enquiryHref)
      : enquiryHref
  const requests = facts.channels.serviceRequests
  return (
    <div className="cv-order">
      <OrderHead title="Book a service" facts={facts} />
      {requests ? (
        <RadioGroup
          className="cv-order-list cv-pick-list"
          aria-label="Choose a service"
          value={picked}
          onValueChange={(value) => {
            if (typeof value === "string") setPicked(value)
          }}
        >
          {catalog.items.map((entry) => (
            <FieldLabel key={entry.id} className="cv-pick">
              <RadioGroupItem
                value={entry.id}
                className="cv-radio"
                aria-label={entry.name}
              />
              <span className="cv-order-name">
                <strong>{entry.name}</strong>
                {itemMeta(entry) ? <small>{itemMeta(entry)}</small> : null}
              </span>
              <span className="cv-order-price">{priceText(entry, chat)}</span>
            </FieldLabel>
          ))}
        </RadioGroup>
      ) : (
        <ul className="cv-order-list">
          {catalog.items.map((entry) => (
            <li key={entry.id}>
              <ItemName item={entry} detail={detail} meta={itemMeta(entry)} />
              <span className="cv-order-price">{priceText(entry, chat)}</span>
            </li>
          ))}
        </ul>
      )}
      {catalog.hasHiddenItems ? (
        <p className="tf-help">A selection of this shop’s items is shown.</p>
      ) : null}
      <div className="cv-order-foot">
        {requests ? (
          <Button
            variant="default"
            type="button"
            className="cv-btn cv-btn-solid cv-wide"
            disabled={!item || detail.action.busy}
            onClick={(event) => {
              if (!item) return
              // One option and the request entry allows it: straight to the
              // request form. Otherwise the detail picks the option first.
              if (direct && request) void detail.action.run(request)
              else detail.open(item, event.currentTarget)
            }}
          >
            {item ? `Request ${item.name}` : "Choose a service"}
          </Button>
        ) : null}
        {askHref ? (
          <WhatsAppLink
            href={askHref}
            className={`cv-btn ${requests ? "cv-btn-line" : "cv-btn-solid"} cv-wide`}
            label={
              item ? `Ask about ${item.name} on WhatsApp` : "Ask on WhatsApp"
            }
          >
            Ask on WhatsApp
          </WhatsAppLink>
        ) : null}
        {detail.action.notice ? (
          <output className="cv-notice">{detail.action.notice}</output>
        ) : null}
      </div>
    </div>
  )
}
