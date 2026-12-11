"use client"

import type { PublicCatalogItem } from "@ewatrade/storefront-contracts/resources"
import { Button } from "@ewatrade/ui/button"
import {
  Field,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@ewatrade/ui/field"
import { Input } from "@ewatrade/ui/input"
import { ToggleGroup, ToggleGroupItem } from "@ewatrade/ui/toggle-group"
import { ArrowLeft01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import { formatMoney, shopPageHref } from "../../commerce/model"
import { CommerceLink } from "../../commerce/navigation"
import {
  useOptionalStorefrontCommerce,
  useStorefrontCommerce,
} from "../../commerce/provider"
import { CommerceGallery } from "../gallery"
import { QuantityStepper } from "../quantity-stepper"
import {
  ProductRatingLink,
  ProductReviews,
  type ProductReviewsState,
} from "../reviews"
import {
  type StorefrontPreorderActions,
  type StorefrontPreorderFactsView,
  preorderDayTime,
  preorderInstantDay,
  preorderLineDue,
  preorderLineLabel,
  preorderMonth,
  preorderScheduleFor,
  preorderStatus,
} from "./model"
import "./preorder.css"

const MAX_PER_BOOKING = 50

/** The adapter's optional preorder actions (absent in Studio previews). */
export function usePreorderActions() {
  // Optional: template dialogs can render outside a commerce-enabled page.
  const commerce = useOptionalStorefrontCommerce()
  if (!commerce || commerce.preview) return undefined
  return (commerce.adapter as { preorders?: StorefrontPreorderActions })
    .preorders
}

/**
 * Preorder inside a template's own item dialog (e.g. catalog-v4), where the
 * shared product page never renders. Shows the same status, plan and booking
 * steps as the product page, without the gallery and breadcrumb.
 */
export function PreorderDialogPanel({
  preorder,
}: {
  preorder: ProductPreorderState
}) {
  const commerce = useOptionalStorefrontCommerce()
  // One catalog option can be on several preorder shipments: pick by preorder item.
  const [preorderItemId, setPreorderItemId] = useState(
    preorder.items[0]?.preorderItemId ?? "",
  )
  const facts =
    preorder.items.find((entry) => entry.preorderItemId === preorderItemId) ??
    preorder.items[0]
  if (!facts || !commerce) return null
  return (
    <div
      className="sf-feature-root sf-preorder sf-preorder--dialog"
      style={commerce.themeStyle}
    >
      <PreorderPrice facts={facts} />
      <PreorderStatusBlock facts={facts} />
      <PreorderOptionPicker
        items={preorder.items}
        selectedId={facts.preorderItemId}
        onSelect={setPreorderItemId}
      />
      <PreorderBooking
        key={facts.preorderItemId}
        facts={facts}
        onStale={preorder.reload}
      />
    </div>
  )
}

/** Preorder facts for a product page; empty when the item isn't offered for preorder. */
export function useProductPreorder(itemId: string) {
  const actions = usePreorderActions()
  const [items, setItems] = useState<StorefrontPreorderFactsView[]>([])
  const [loaded, setLoaded] = useState(!actions || !itemId)
  const [checkedItemId, setCheckedItemId] = useState(itemId)
  const latest = useRef(itemId)
  latest.current = itemId
  // A different item must not show the last item's preorder or skip its check.
  if (checkedItemId !== itemId) {
    setCheckedItemId(itemId)
    setItems([])
    setLoaded(!actions || !itemId)
  }
  const reload = useCallback(async () => {
    if (!actions || !itemId) return
    try {
      // A server action cut off by navigation may never settle; don't keep
      // the buy area waiting on it.
      const result = await Promise.race([
        actions.read(itemId),
        new Promise<{ ok: false }>((resolve) =>
          setTimeout(() => resolve({ ok: false }), 4000),
        ),
      ])
      if (latest.current !== itemId) return
      if (result.ok) setItems(result.items)
    } catch {
      // A failed check falls back to the normal product page.
    } finally {
      if (latest.current === itemId) setLoaded(true)
    }
  }, [actions, itemId])
  useEffect(() => {
    void reload()
  }, [reload])
  return { items, loaded, reload }
}

export type ProductPreorderState = ReturnType<typeof useProductPreorder>

function newRequestId() {
  return crypto.randomUUID()
}

/** Options on preorder; repeated names get their book-by day to tell them apart. */
function PreorderOptionPicker({
  items,
  selectedId,
  onSelect,
}: {
  items: StorefrontPreorderFactsView[]
  selectedId: string
  onSelect(id: string): void
}) {
  if (items.length < 2) return null
  const repeated = (name: string) =>
    items.filter((entry) => entry.optionName === name).length > 1
  return (
    <FieldSet className="sf-feature-options">
      <FieldLegend variant="label">Choose an option</FieldLegend>
      <ToggleGroup
        className="sf-feature-option-group"
        value={[selectedId]}
        onValueChange={(value: string[]) => {
          if (value[0]) onSelect(value[0])
        }}
        aria-label="Options"
      >
        {items.map((entry) => (
          <ToggleGroupItem
            key={entry.preorderItemId}
            value={entry.preorderItemId}
            className="sf-feature-option"
          >
            <span className="sf-feature-option__name">
              {entry.optionName}
              {repeated(entry.optionName)
                ? ` · book by ${preorderInstantDay(entry.commitDeadline)}`
                : ""}
            </span>
            <span className="sf-feature-option__price">
              {formatMoney(entry.unitPriceMinor, entry.currencyCode)}
            </span>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </FieldSet>
  )
}

/** Product page for an item offered for preorder (Workshop 01 Shop rows). */
export function ProductPreorderDetail({
  item,
  preorder,
  reviews,
  onWriteReview,
}: {
  item: PublicCatalogItem
  preorder: ProductPreorderState
  reviews: ProductReviewsState
  onWriteReview(): void
}) {
  const { snapshot, href } = useStorefrontCommerce()
  // One catalog option can be on several preorder shipments: pick by preorder item.
  const [preorderItemId, setPreorderItemId] = useState(
    preorder.items[0]?.preorderItemId ?? "",
  )
  const facts =
    preorder.items.find((entry) => entry.preorderItemId === preorderItemId) ??
    preorder.items[0]
  const option = item.options.find((entry) => entry.id === facts?.offeringId)
  if (!facts) return null
  return (
    <article className="sf-feature-product sf-feature-wrap sf-preorder">
      <nav className="sf-feature-breadcrumb" aria-label="Breadcrumb">
        <CommerceLink href={href(shopPageHref(snapshot.composition.pages))}>
          <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={2} />
          Shop
        </CommerceLink>
        {item.category ? (
          <>
            <span aria-hidden="true">/</span>
            <CommerceLink
              href={href(
                `/shop?category=${encodeURIComponent(item.category.id)}`,
              )}
            >
              {item.category.name}
            </CommerceLink>
          </>
        ) : null}
      </nav>
      <div className="sf-feature-product__grid">
        <div className="sf-feature-product__media">
          <CommerceGallery
            key={facts.preorderItemId}
            item={item}
            kind="product"
            optionPhotoUrl={option?.photoUrl}
          />
        </div>
        <div className="sf-feature-product__info">
          <h1 className="sf-feature-display sf-feature-display--product">
            {item.name}
          </h1>
          <PreorderPrice facts={facts} />
          <ProductRatingLink item={item} />
          <PreorderStatusBlock facts={facts} />
          {item.description ? (
            <p className="sf-feature-lead sf-feature-product__desc">
              {item.description}
            </p>
          ) : null}
          <PreorderOptionPicker
            items={preorder.items}
            selectedId={facts.preorderItemId}
            onSelect={setPreorderItemId}
          />
          <PreorderBooking
            key={facts.preorderItemId}
            facts={facts}
            onStale={preorder.reload}
          />
        </div>
      </div>
      <ProductReviews item={item} state={reviews} onWrite={onWriteReview} />
    </article>
  )
}

function PreorderPrice({ facts }: { facts: StorefrontPreorderFactsView }) {
  const fixed = facts.shippingMode === "FIXED" && facts.unitShippingMinor
  return (
    <p className="sf-feature-product__price">
      {formatMoney(
        facts.unitPriceMinor + (fixed ? (facts.unitShippingMinor ?? 0) : 0),
        facts.currencyCode,
      )}
      <span className="sf-feature-unit">
        {" "}
        per unit
        {fixed
          ? ", shipping included"
          : facts.shippingMode === "LATER"
            ? " + shipping"
            : ""}
      </span>
    </p>
  )
}

function PreorderStatusBlock({
  facts,
}: { facts: StorefrontPreorderFactsView }) {
  const status = preorderStatus(facts)
  const open = facts.acceptingBookings
  return (
    <div className="sf-preorder-status">
      <p className="sf-preorder-status__line">
        <span className="sf-preorder-pill" data-tone={status.tone}>
          {status.label}
        </span>
        {status.detail ? (
          <span className="sf-feature-muted">{status.detail}</span>
        ) : null}
        {open && facts.placesLeft !== null ? (
          <span className="sf-preorder-pill" data-tone="low">
            {facts.placesLeft === 1
              ? "1 place left"
              : `${facts.placesLeft} places left`}
          </span>
        ) : null}
      </p>
      {status.progress !== null ? (
        <div className="sf-preorder-bar" aria-hidden="true">
          <i style={{ width: `${status.progress * 100}%` }} />
        </div>
      ) : null}
      <dl className="sf-preorder-facts">
        <div>
          <dt>{open ? "Book by" : "Bookings closed"}</dt>
          <dd>{preorderDayTime(facts.commitDeadline)}</dd>
        </div>
        {facts.progress.estimatedArrivalAt ? (
          <div>
            <dt>Arrives</dt>
            <dd>
              {preorderMonth(facts.progress.estimatedArrivalAt)}{" "}
              <span className="sf-feature-muted">· estimate</span>
            </dd>
          </div>
        ) : null}
      </dl>
    </div>
  )
}

function PreorderBooking({
  facts,
  onStale,
}: {
  facts: StorefrontPreorderFactsView
  onStale(): Promise<void>
}) {
  const actions = usePreorderActions()
  const { snapshot, customer, navigate, href } = useStorefrontCommerce()
  const business = snapshot.resources.business.name
  const max = Math.min(MAX_PER_BOOKING, facts.placesLeft ?? MAX_PER_BOOKING)
  const [quantity, setQuantity] = useState("1")
  const [step, setStep] = useState<"item" | "details">("item")
  const [name, setName] = useState(
    customer?.signedIn ? (customer.name ?? "") : "",
  )
  const [phone, setPhone] = useState(
    customer?.signedIn ? (customer.phone ?? "") : "",
  )
  const [accepted, setAccepted] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState<{
    tone: "bad" | "info"
    text: string
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const requestId = useRef(newRequestId())
  const ids = { qty: useId(), name: useId(), phone: useId(), terms: useId() }
  const headingRef = useRef<HTMLHeadingElement>(null)
  const qty = Math.max(1, Math.min(max, Math.floor(Number(quantity)) || 1))
  const schedule = preorderScheduleFor(facts, qty)
  const later = facts.shippingMode === "LATER"
  const verify = facts.paymentMode === "VERIFY_THEN_PAY"
  // Any change to what is booked is a new request.
  const fresh = () => {
    requestId.current = newRequestId()
  }
  useEffect(() => {
    if (step === "details") headingRef.current?.focus()
  }, [step])

  if (!facts.acceptingBookings)
    return (
      <div className="sf-feature-product__actions">
        <output
          className="sf-feature-stock sf-feature-stock--block"
          data-tone="out"
        >
          {facts.state === "FULLY_BOOKED"
            ? "Fully booked"
            : `Bookings closed on ${preorderDayTime(facts.commitDeadline)}`}
        </output>
      </div>
    )

  const submit = async () => {
    if (!actions || busy) return
    const next: Record<string, string> = {}
    if (!name.trim()) next.customerName = "Enter your name."
    if (phone.replace(/\D/g, "").length < 7)
      next.customerPhone = "Enter your WhatsApp number."
    if (!accepted) next.acceptTerms = "Accept the terms to book."
    setErrors(next)
    setMessage(null)
    if (Object.keys(next).length) return
    setBusy(true)
    const result = await actions.book({
      clientRequestId: requestId.current,
      preorderItemId: facts.preorderItemId,
      quantity: qty,
      customerName: name.trim(),
      customerPhone: phone.trim(),
      acceptTerms: true,
      observedUnitPriceMinor: facts.unitPriceMinor,
      observedUnitShippingMinor: facts.unitShippingMinor,
      observedPlanId: facts.plan.id,
    })
    if (result.ok) {
      navigate(href(result.bookingPath))
      return
    }
    setBusy(false)
    if (result.fields) setErrors(result.fields)
    if (
      result.code === "PRICE_CHANGED" ||
      result.code === "FULLY_BOOKED" ||
      result.code === "DEADLINE_PASSED" ||
      result.code === "UNAVAILABLE"
    ) {
      fresh()
      setMessage({
        tone: "bad",
        text:
          result.code === "FULLY_BOOKED"
            ? "Those places went a moment ago. Nothing was booked and you haven't paid anything."
            : result.code === "PRICE_CHANGED"
              ? "The price or plan changed. Check the new amounts, then book again."
              : result.message,
      })
      setStep("item")
      await onStale()
      return
    }
    setMessage({ tone: "bad", text: result.message })
  }

  if (step === "details")
    return (
      <div className="sf-preorder-book" data-step="details">
        <h2 className="sf-feature-subtitle" tabIndex={-1} ref={headingRef}>
          Book {qty} {qty === 1 ? "unit" : "units"}
        </h2>
        <ul className="sf-preorder-rows">
          <li>
            <span>
              {facts.itemName}
              <small>
                {qty} × {formatMoney(facts.unitPriceMinor, facts.currencyCode)}
                {later ? ", shipping set later" : ""}
              </small>
            </span>
            <b>{formatMoney(schedule.totalMinor, facts.currencyCode)}</b>
          </li>
          <li>
            <span>{verify ? "After approval" : "Pay now"}</span>
            <b>{formatMoney(schedule.nowMinor, facts.currencyCode)}</b>
          </li>
        </ul>
        <Field
          className="sf-feature-qty"
          data-invalid={errors.customerName ? true : undefined}
        >
          <FieldLabel htmlFor={ids.name}>Your name</FieldLabel>
          <Input
            id={ids.name}
            value={name}
            autoComplete="name"
            maxLength={120}
            aria-invalid={errors.customerName ? true : undefined}
            onChange={(event) => setName(event.target.value)}
          />
          {errors.customerName ? (
            <FieldError>{errors.customerName}</FieldError>
          ) : null}
        </Field>
        <Field
          className="sf-feature-qty"
          data-invalid={errors.customerPhone ? true : undefined}
        >
          <FieldLabel htmlFor={ids.phone}>WhatsApp number</FieldLabel>
          <Input
            id={ids.phone}
            value={phone}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="0803 000 0000"
            maxLength={32}
            aria-invalid={errors.customerPhone ? true : undefined}
            onChange={(event) => setPhone(event.target.value)}
          />
          {errors.customerPhone ? (
            <FieldError>{errors.customerPhone}</FieldError>
          ) : null}
        </Field>
        <div
          className="sf-preorder-terms"
          data-invalid={errors.acceptTerms ? true : undefined}
        >
          <p className="sf-preorder-terms__text">{facts.termsText}</p>
          <label className="sf-preorder-terms__check" htmlFor={ids.terms}>
            <input
              id={ids.terms}
              type="checkbox"
              checked={accepted}
              aria-invalid={errors.acceptTerms ? true : undefined}
              onChange={(event) => {
                setAccepted(event.target.checked)
                setErrors(({ acceptTerms: _, ...rest }) => rest)
              }}
            />
            I accept these terms
          </label>
        </div>
        {errors.acceptTerms ? (
          <p className="sf-preorder-error" role="alert">
            {errors.acceptTerms}
          </p>
        ) : null}
        {message ? (
          <p className="sf-preorder-note" data-tone={message.tone} role="alert">
            {message.text}
          </p>
        ) : null}
        <div className="sf-feature-product__actions">
          <Button
            size="lg"
            className="sf-feature-primary sf-feature-add"
            onClick={() => void submit()}
            disabled={busy || !actions}
          >
            {busy
              ? "Booking…"
              : verify
                ? "Send booking request"
                : `Book and pay ${formatMoney(schedule.nowMinor, facts.currencyCode)}`}
          </Button>
          <Button
            size="lg"
            variant="outline"
            className="sf-feature-add"
            onClick={() => setStep("item")}
            disabled={busy}
          >
            Back
          </Button>
        </div>
      </div>
    )

  return (
    <>
      <section className="sf-preorder-section" aria-label="Price per unit">
        <h2 className="sf-preorder-label">Price per unit</h2>
        <ul className="sf-preorder-rows">
          <li>
            <span>Item</span>
            <b>{formatMoney(facts.unitPriceMinor, facts.currencyCode)}</b>
          </li>
          <li>
            {later ? (
              <>
                <span>
                  Shipping to Nigeria
                  <small>To be set. You'll pay it once it's set.</small>
                </span>
                <span className="sf-preorder-tag">Later</span>
              </>
            ) : (
              <>
                <span>Shipping to Nigeria</span>
                <b>
                  {formatMoney(
                    facts.unitShippingMinor ?? 0,
                    facts.currencyCode,
                  )}
                </b>
              </>
            )}
          </li>
        </ul>
      </section>
      <Field className="sf-feature-qty">
        <FieldLabel htmlFor={ids.qty}>Quantity</FieldLabel>
        <QuantityStepper
          id={ids.qty}
          value={quantity}
          scale={0}
          max={max}
          label="Quantity"
          onChange={(value) => {
            setQuantity(value)
            fresh()
          }}
        />
      </Field>
      <section className="sf-preorder-section" aria-live="polite">
        <h2 className="sf-preorder-label">Your payments for {qty}</h2>
        <ul className="sf-preorder-rows">
          {schedule.lines.map((line) => (
            <li key={line.key}>
              <span>
                {preorderLineLabel(line)}
                <small>{preorderLineDue(line)}</small>
              </span>
              <b>{formatMoney(line.amountMinor, facts.currencyCode)}</b>
            </li>
          ))}
          {later ? (
            <li>
              <span>
                Shipping
                <small>Due once it's set</small>
              </span>
              <span className="sf-preorder-tag">To be set</span>
            </li>
          ) : null}
          <li className="sf-preorder-rows__total">
            <span>Total{later ? " before shipping" : ""}</span>
            <b>{formatMoney(schedule.totalMinor, facts.currencyCode)}</b>
          </li>
        </ul>
      </section>
      {message ? (
        <p className="sf-preorder-note" data-tone={message.tone} role="alert">
          {message.text}
        </p>
      ) : null}
      <div className="sf-feature-product__actions">
        <Button
          size="lg"
          className="sf-feature-primary sf-feature-add"
          onClick={() => {
            setMessage(null)
            setStep("details")
          }}
          disabled={!actions}
        >
          {verify
            ? `Request to book ${qty}`
            : `Book ${qty} · pay ${formatMoney(schedule.nowMinor, facts.currencyCode)} now`}
        </Button>
      </div>
      <p className="sf-feature-fine">
        {verify
          ? `${business} approves first. Then you pay ${formatMoney(schedule.nowMinor, facts.currencyCode)}.`
          : `Your place is held for ${facts.holdHours} hours while you pay.`}
      </p>
    </>
  )
}
