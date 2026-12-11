"use client"

import { Button } from "@ewatrade/ui/button"
import { useEffect, useState } from "react"
import { formatMoney } from "../../commerce/model"
import { CommerceLink } from "../../commerce/navigation"
import { useStorefrontCommerce } from "../../commerce/provider"
import { StorefrontFeatureFrame } from "../frame"
import {
  PREORDER_STAGES,
  type PreorderBookingLine,
  type StorefrontPreorderBookingActions,
  type StorefrontPreorderBookingView,
  preorderBookingHeadline,
  preorderDayTime,
  preorderInstantDay,
  preorderLineDue,
  preorderLineLabel,
  preorderMonth,
} from "./model"
import "./preorder.css"

const LINE_TAG: Record<PreorderBookingLine["status"], string> = {
  PAID: "Paid",
  DUE: "Due",
  OVERDUE: "Overdue",
  UPCOMING: "Due",
}

function useCountdown(until: string | null) {
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    if (!until) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [until])
  if (!until || now === null) return null
  const left = Math.max(0, Math.floor((Date.parse(until) - now) / 1000))
  return {
    left,
    text: [Math.floor(left / 3600), Math.floor(left / 60) % 60, left % 60]
      .map((part) => String(part).padStart(2, "0"))
      .join(":"),
  }
}

/** The buyer's private booking page (Workshop 01 Shop rows). */
export function PreorderBookingPage({
  token,
  booking,
  actions,
}: {
  token: string
  booking: StorefrontPreorderBookingView
  actions: StorefrontPreorderBookingActions
}) {
  return (
    <StorefrontFeatureFrame>
      <BookingBody token={token} booking={booking} actions={actions} />
    </StorefrontFeatureFrame>
  )
}

function BookingBody({
  token,
  booking,
  actions,
}: {
  token: string
  booking: StorefrontPreorderBookingView
  actions: StorefrontPreorderBookingActions
}) {
  const { refresh, href } = useStorefrontCommerce()
  const money = (minor: number) => formatMoney(minor, booking.currencyCode)
  const countdown = useCountdown(
    booking.status === "HELD" ? booking.holdExpiresAt : null,
  )
  const [copied, setCopied] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState<"ask" | "busy" | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (countdown?.left === 0) refresh()
  }, [countdown?.left, refresh])
  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(key)
    } catch {
      setCopied(null)
    }
  }
  const cancel = async () => {
    setCancelling("busy")
    setError(null)
    const result = await actions.cancel(token, {
      expectedRevision: booking.revision,
    })
    if (!result.ok) {
      setError(result.message)
      setCancelling(null)
      return
    }
    refresh()
  }
  const dueNowMinor = booking.lines
    .filter((line) => line.atBooking)
    .reduce((sum, line) => sum + line.amountMinor - line.paidMinor, 0)
  const awaitingFirst =
    booking.status === "HELD" || booking.status === "AWAITING_PAYMENT"
  const live =
    awaitingFirst ||
    booking.status === "ACTIVE" ||
    booking.status === "CONVERTED"
  const closed =
    booking.status === "EXPIRED" ||
    booking.status === "CANCELLED" ||
    booking.status === "REFUND_PENDING" ||
    booking.status === "REFUNDED"
  const next = booking.nextDue
  const nextLine = next
    ? booking.lines.find((line) => line.key === next.key)
    : undefined
  const title = `${booking.quantity} × ${booking.itemName ?? "Preorder"}${
    booking.optionName && booking.optionName !== booking.itemName
      ? ` (${booking.optionName})`
      : ""
  }`
  const stageIndex = PREORDER_STAGES.findIndex(
    (entry) => entry.stage === booking.progress.stage,
  )

  return (
    <article className="sf-feature-wrap sf-feature-narrow sf-preorder sf-preorder-booking">
      <header className="sf-preorder-booking__head">
        <p className="sf-preorder-label">
          Booking {booking.reference} · {booking.customerName}
        </p>
        <h1 className="sf-feature-title">{title}</h1>
        <p className="sf-preorder-booking__headline">
          {preorderBookingHeadline(booking)}
        </p>
      </header>

      {booking.status === "HELD" && countdown ? (
        <p className="sf-preorder-timer" role="timer">
          <span>{countdown.left > 0 ? "Place held" : "Hold ended"}</span>
          <b>{countdown.text}</b>
        </p>
      ) : null}
      {booking.status === "AWAITING_APPROVAL" ? (
        <p className="sf-preorder-note" data-tone="info">
          {booking.businessName} will approve your booking. Then you pay{" "}
          {money(dueNowMinor)}. We'll message you on WhatsApp.
        </p>
      ) : null}
      {booking.status === "EXPIRED" ? (
        <p className="sf-preorder-note" data-tone="bad">
          We didn't get your payment in time, so the place was released. If you
          already paid, message {booking.businessName} with your receipt.
        </p>
      ) : null}
      {booking.status === "REFUND_PENDING" ? (
        <p className="sf-preorder-note" data-tone="bad">
          This preorder was cancelled. {booking.businessName} will refund{" "}
          {money(booking.paidMinor)} to your bank.
        </p>
      ) : null}
      {booking.status === "REFUNDED" ? (
        <p className="sf-preorder-note" data-tone="info">
          {booking.businessName} has refunded your payment.
        </p>
      ) : null}
      {booking.status === "CANCELLED" ? (
        <p className="sf-preorder-note" data-tone="info">
          Nothing more is due for this booking.
        </p>
      ) : null}

      {!closed ? (
        <div className="sf-preorder-money">
          <div>
            <span>Paid</span>
            <b>{money(booking.paidMinor)}</b>
          </div>
          <div>
            <span>Balance</span>
            <b>{money(booking.balanceMinor)}</b>
          </div>
        </div>
      ) : null}

      {awaitingFirst && dueNowMinor > 0 ? (
        <section className="sf-preorder-next">
          <p className="sf-preorder-label">First payment</p>
          <p className="sf-preorder-next__amount">{money(dueNowMinor)}</p>
          <p className="sf-feature-muted">
            Transfer to the account below, with{" "}
            <span className="sf-preorder-nowrap">{booking.reference}</span> as
            the note. {booking.businessName} checks it, then your booking is
            confirmed.
          </p>
        </section>
      ) : booking.status === "ACTIVE" && next ? (
        <section
          className="sf-preorder-next"
          data-tone={next.status === "OVERDUE" ? "bad" : undefined}
        >
          <p className="sf-preorder-label">
            {next.status === "OVERDUE" ? "Overdue" : "Next payment"}
          </p>
          <p className="sf-preorder-next__amount">{money(next.amountMinor)}</p>
          <p className="sf-feature-muted">
            {nextLine
              ? next.status === "OVERDUE"
                ? `${preorderLineLabel(nextLine)} was due ${nextLine.dueDate ? preorderInstantDay(next.dueAt ?? "") : "at booking"}. Pay now to keep your booking.`
                : nextLine.atBooking
                  ? `${preorderLineLabel(nextLine)} · due at booking`
                  : `${preorderLineLabel(nextLine)} · due by ${preorderInstantDay(next.dueAt ?? "")}`
              : null}
          </p>
        </section>
      ) : live && booking.balanceMinor === 0 && !booking.shippingPending ? (
        <section className="sf-preorder-next">
          <p className="sf-preorder-label">All paid</p>
          <p className="sf-preorder-next__amount">{money(booking.paidMinor)}</p>
          <p className="sf-feature-muted">
            {booking.progress.stage === "ARRIVED"
              ? `${booking.businessName} will message you about pickup or delivery.`
              : "We'll let you know when it arrives."}
          </p>
        </section>
      ) : null}

      {!closed || booking.paidMinor > 0 ? (
        <section className="sf-preorder-section">
          <h2 className="sf-preorder-label">Your plan</h2>
          <ul className="sf-preorder-rows">
            {booking.lines.map((line) => (
              <li key={line.key}>
                <span>
                  {preorderLineLabel(line)}
                  <small>
                    {line.atBooking
                      ? booking.status === "AWAITING_APPROVAL"
                        ? "Due after approval"
                        : "Due at booking"
                      : line.dueAt
                        ? `By ${preorderInstantDay(line.dueAt)}`
                        : preorderLineDue(line)}
                  </small>
                </span>
                <span className="sf-preorder-rows__end">
                  <b>{money(line.amountMinor)}</b>
                  {live ? (
                    <span className="sf-preorder-tag" data-status={line.status}>
                      {LINE_TAG[line.status]}
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
            {booking.shippingPending ? (
              <li>
                <span>
                  Shipping
                  <small>To be set. You'll pay it once it's set.</small>
                </span>
                <span className="sf-preorder-tag">To be set</span>
              </li>
            ) : null}
          </ul>
        </section>
      ) : null}

      {live ? (
        <section className="sf-preorder-section">
          <h2 className="sf-preorder-label">Shipment</h2>
          <ol className="sf-preorder-steps">
            {PREORDER_STAGES.map((entry, index) => {
              const done = index <= stageIndex
              const current = index === stageIndex + 1
              return (
                <li
                  key={entry.stage}
                  data-state={done ? "done" : current ? "now" : undefined}
                >
                  <span className="sf-preorder-steps__dot" aria-hidden="true" />
                  <span>
                    {entry.label}
                    {index === stageIndex && booking.progress.updatedAt ? (
                      <small>
                        Since {preorderInstantDay(booking.progress.updatedAt)}
                      </small>
                    ) : null}
                    {entry.stage === "ARRIVED" &&
                    !done &&
                    booking.progress.estimatedArrivalAt ? (
                      <small>
                        {preorderMonth(booking.progress.estimatedArrivalAt)} ·
                        estimate
                      </small>
                    ) : null}
                  </span>
                </li>
              )
            })}
          </ol>
        </section>
      ) : null}

      {booking.bank && booking.balanceMinor > 0 ? (
        <section className="sf-preorder-section">
          <h2 className="sf-preorder-label">Pay by transfer to</h2>
          <ul className="sf-preorder-rows">
            {booking.bank.bankName ? (
              <li>
                <span>
                  <small>Bank</small>
                  {booking.bank.bankName}
                </span>
              </li>
            ) : null}
            <li>
              <span>
                <small>Account number</small>
                <b className="sf-preorder-mono">{booking.bank.accountNumber}</b>
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  void copy("account", booking.bank?.accountNumber ?? "")
                }
              >
                {copied === "account" ? "Copied" : "Copy"}
              </Button>
            </li>
            {booking.bank.accountHolder ? (
              <li>
                <span>
                  <small>Account name</small>
                  {booking.bank.accountHolder}
                </span>
              </li>
            ) : null}
            <li>
              <span>
                <small>Transfer note</small>
                <b className="sf-preorder-mono">{booking.reference}</b>
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void copy("reference", booking.reference)}
              >
                {copied === "reference" ? "Copied" : "Copy"}
              </Button>
            </li>
          </ul>
        </section>
      ) : null}

      <details className="sf-preorder-section sf-preorder-terms-read">
        <summary>
          Terms you accepted on {preorderDayTime(booking.termsAcceptedAt)}
        </summary>
        <p className="sf-preorder-terms__text">{booking.termsText}</p>
      </details>

      {booking.canCancel ? (
        <div className="sf-preorder-section">
          {cancelling === "ask" || cancelling === "busy" ? (
            <div className="sf-preorder-confirm">
              <p>Cancel this booking? Your place will be released.</p>
              <div className="sf-preorder-confirm__actions">
                <Button
                  variant="destructive"
                  onClick={() => void cancel()}
                  disabled={cancelling === "busy"}
                >
                  {cancelling === "busy" ? "Cancelling…" : "Cancel booking"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setCancelling(null)}
                  disabled={cancelling === "busy"}
                >
                  Keep it
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="outline" onClick={() => setCancelling("ask")}>
              {booking.status === "AWAITING_APPROVAL"
                ? "Cancel request"
                : "Cancel booking"}
            </Button>
          )}
          {error ? (
            <p className="sf-preorder-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}

      <p className="sf-feature-fine sf-preorder-section">
        Keep this link: it's your booking page.{" "}
        <CommerceLink className="sf-feature-link" href={href("/")}>
          Back to {booking.businessName}
        </CommerceLink>
      </p>
    </article>
  )
}
