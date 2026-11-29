"use client"

import {
  ReceiptAppointment,
  isLiveAppointment,
  preferredDateNote,
} from "./appointment"
export { ReceiptAppointment, preferredDateNote } from "./appointment"

import { StorefrontFeatureFrame } from "../frame"

import { CommerceLink } from "../../commerce/navigation"
import { storefrontItemHref } from "../../links"

import { Alert, AlertDescription, AlertTitle } from "@ewatrade/ui/alert"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@ewatrade/ui/alert-dialog"
import { Badge } from "@ewatrade/ui/badge"
import { Button, buttonVariants } from "@ewatrade/ui/button"
import { Field, FieldDescription, FieldLabel } from "@ewatrade/ui/field"
import { Input } from "@ewatrade/ui/input"
import { Separator } from "@ewatrade/ui/separator"
import { Spinner } from "@ewatrade/ui/spinner"
import { Textarea } from "@ewatrade/ui/textarea"
import {
  CheckmarkCircle02Icon,
  Copy01Icon,
  WhatsappIcon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useEffect, useId, useRef, useState } from "react"
import {
  formatMoney,
  formatPreferredDate,
  newClientId,
  zoneLabel,
} from "../../commerce/model"
import { useStorefrontCommerce } from "../../commerce/provider"

export type { ReceiptView } from "@ewatrade/storefront-contracts/receipt"
import {
  type StorefrontLifecycle,
  storefrontLifecycleStepIndex,
} from "@ewatrade/storefront-contracts/lifecycle"
import type {
  OrderFacts,
  ReceiptView,
  StorefrontReceiptStage as Stage,
} from "@ewatrade/storefront-contracts/receipt"

/** Payment wording from canonical Order facts. "I have paid" is never settled. */
function paymentLabel(order: OrderFacts, paymentUrl: string | null) {
  if (order.paymentStatus === "PAID") return "Paid"
  if (order.paymentReport?.status === "SUBMITTED") return "Checking"
  if (order.paidMinor > 0) return "Part-paid"
  if (paymentUrl) return "Ready to pay"
  return "Not paid yet"
}

const stageCopy: Record<Stage, { title: string; next: string; tone: string }> =
  {
    received: {
      title: "Request received",
      next: "The business is checking your request. They'll confirm on WhatsApp before you pay anything.",
      tone: "waiting",
    },
    needs_information: {
      title: "The business has a question",
      next: "Reply below so the business can continue with your request.",
      tone: "attention",
    },
    quoted: {
      title: "Quote ready",
      next: "Review the quote. Nothing starts until you accept it.",
      tone: "attention",
    },
    confirmed: {
      title: "Confirmed",
      next: "Your order is confirmed. Payment details appear here when the business shares them.",
      tone: "good",
    },
    ready: { title: "Ready", next: "Your order is ready.", tone: "good" },
    completed: {
      title: "Completed",
      next: "This order is complete. Thank you.",
      tone: "good",
    },
    declined: {
      title: "Not accepted",
      next: "The business couldn't take this request. See their reason below.",
      tone: "closed",
    },
    withdrawn: {
      title: "Withdrawn",
      next: "You withdrew this request.",
      tone: "closed",
    },
    cancelled: {
      title: "Cancelled",
      next: "This order was cancelled.",
      tone: "closed",
    },
  }

/** Customer wording for the shared lifecycle timeline. */
const timelineSteps = [
  "Submitted",
  "Approved",
  "Awaiting payment",
  "Payment sent",
  "Paid",
  "Ready",
  "Completed",
] as const
const terminalLabels: Partial<Record<StorefrontLifecycle, string>> = {
  declined: "Declined",
  cancelled: "Cancelled",
  withdrawn: "Withdrawn",
}

function Timeline({
  lifecycle,
  delivery,
}: {
  lifecycle: StorefrontLifecycle
  delivery: boolean
}) {
  const terminal = terminalLabels[lifecycle]
  const current = storefrontLifecycleStepIndex(lifecycle)
  const labels = terminal
    ? (["Submitted", terminal] as const)
    : timelineSteps.map((label) =>
        label === "Ready" && delivery ? "On its way" : label,
      )
  const at = terminal ? 1 : current
  return (
    <ol
      className="sf-feature-progress sf-feature-timeline"
      aria-label="Progress"
    >
      {labels.map((label, index) => (
        <li
          key={label}
          data-done={index <= at || undefined}
          data-closed={(terminal && index === 1) || undefined}
          aria-current={index === at ? "step" : undefined}
        >
          <span className="sf-feature-progress__dot" aria-hidden="true">
            {index <= at ? (
              <HugeiconsIcon icon={CheckmarkCircle02Icon} strokeWidth={2} />
            ) : null}
          </span>
          {label}
        </li>
      ))}
    </ol>
  )
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={`Copy ${label}`}
      onClick={() => {
        void navigator.clipboard
          ?.writeText(value)
          .then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
          })
          .catch(() => undefined)
      }}
    >
      <HugeiconsIcon icon={Copy01Icon} strokeWidth={1.8} />
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
    </Button>
  )
}

const steps = ["Sent", "Confirmed", "Paid", "Done"] as const
function progress(receipt: ReceiptView) {
  if (["declined", "withdrawn", "cancelled"].includes(receipt.stage)) return -1
  if (receipt.stage === "completed") return 3
  if (receipt.order?.paymentStatus === "PAID") return 2
  if (receipt.order) return 1
  return 0
}

function paymentState(order: OrderFacts) {
  if (order.paymentStatus === "PAID") return "Paid in full"
  if (order.paymentReport?.status === "SUBMITTED")
    return "Checking your payment. The business confirms it once received."
  if (order.paymentReport?.status === "NOT_RECEIVED")
    return "The business hasn't received your payment yet. Check the payment page for details."
  if (order.paidMinor > 0)
    return `Part paid. ${formatMoney(order.balanceMinor, order.currencyCode)} left to pay.`
  return "Not paid yet"
}

export function StorefrontReceipt({ receipt }: { receipt: ReceiptView }) {
  const { adapter, href, themeStyle, refresh, refreshing } =
    useStorefrontCommerce()
  const [confirmWithdraw, setConfirmWithdraw] = useState(false)
  const base = stageCopy[receipt.stage]
  const preferences = receipt
  const deliveryDetailsNeeded =
    receipt.kind === "order" &&
    receipt.fulfilment === "delivery" &&
    !receipt.deliveryAddress?.trim()
  // Confirmed orders say what to do about payment from canonical Order facts.
  const stageBased =
    receipt.stage === "confirmed" && receipt.order
      ? receipt.order.paymentStatus === "PAID"
        ? {
            ...base,
            title: "Paid",
            next: "Paid in full. The business will let you know when it's ready.",
          }
        : receipt.order.paymentReport?.status === "SUBMITTED"
          ? {
              ...base,
              title: "Payment checking",
              next: "You told the business you've paid. They'll confirm once it arrives in their account.",
            }
          : receipt.order.paidMinor > 0
            ? {
                ...base,
                title: "Part-paid",
                next: paymentState(receipt.order),
              }
            : receipt.paymentUrl
              ? {
                  ...base,
                  title: "Ready to pay",
                  next: "Check the items, delivery fee and total, then open the payment details.",
                }
              : base
      : receipt.stage === "needs_information" && deliveryDetailsNeeded
        ? {
            ...base,
            title: "The business needs delivery details",
            next: "Reply with your address or a landmark so they can confirm the delivery cost.",
          }
        : base
  const lifecycle = receipt.lifecycle
  const copy =
    lifecycle === "cancelled"
      ? {
          ...stageCopy.cancelled,
          next: "The business cancelled this order. Their reason is below.",
        }
      : lifecycle === "ready"
        ? receipt.fulfilment === "delivery"
          ? {
              ...stageCopy.ready,
              title: "On its way",
              next: "Your order is on its way to you.",
            }
          : {
              ...stageCopy.ready,
              title: "Ready for pickup",
              next: "Your order is ready. Pick it up from the business.",
            }
        : lifecycle === "awaiting_payment" && receipt.payment
          ? {
              ...stageCopy.confirmed,
              title:
                receipt.order?.paymentReport?.status === "NOT_RECEIVED"
                  ? "Payment not received yet"
                  : "Ready to pay",
              next:
                receipt.order?.paymentReport?.status === "NOT_RECEIVED"
                  ? "The business hasn't received your transfer. Check the details below and tap I've paid once it's sent."
                  : "Transfer the amount below to the business's bank account, then tap I've paid.",
            }
          : stageBased
  const order = receipt.order
  const payLabel = order ? paymentLabel(order, receipt.paymentUrl) : null
  // Items the customer saw versus what the business confirmed.
  const totalChanged =
    order?.subtotalMinor !== undefined &&
    receipt.observedSubtotalMinor !== undefined &&
    order.subtotalMinor !== receipt.observedSubtotalMinor
  const aheadLines = receipt.lines.some((line) => line.preorder === true)
  const step = progress(receipt)
  const [claimOpen, setClaimOpen] = useState(false)
  const [claimFile, setClaimFile] = useState<File | null>(null)
  const [reply, setReply] = useState("")
  const [declineReason, setDeclineReason] = useState("")
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{
    tone: "error" | "ok"
    text: string
  } | null>(null)
  const replyId = useRef(newClientId())
  const headingRef = useRef<HTMLHeadingElement>(null)
  // Arriving from checkout or a request form, move focus to the status heading
  // once so screen readers announce it ("Request received"). Not on re-renders.
  useEffect(() => {
    headingRef.current?.focus()
  }, [])
  const ids = { reply: useId(), decline: useId(), proof: useId() }
  const run = async (
    key: string,
    action: () => Promise<{ ok: boolean; message?: string }>,
    done: string,
  ) => {
    if (busy || refreshing) return
    setBusy(key)
    setMessage(null)
    try {
      const result = await action()
      if (result.ok) {
        setMessage({ tone: "ok", text: done })
        setReply("")
        setDeclineReason("")
        setConfirmWithdraw(false)
        setClaimOpen(false)
        setClaimFile(null)
        replyId.current = newClientId()
        refresh()
      } else
        setMessage({
          tone: "error",
          text: result.message ?? "That didn't work. Try again.",
        })
    } catch {
      setMessage({
        tone: "error",
        text: "We couldn't reach the business. Try again.",
      })
    } finally {
      setBusy(null)
    }
  }
  const whatsappDraft = receipt.businessWhatsApp
    ? `https://wa.me/${receipt.businessWhatsApp.replace(/\D/g, "")}?text=${encodeURIComponent(`Hello ${receipt.businessName}, about my request ${receipt.reference}.`)}`
    : null
  const total =
    receipt.order?.totalMinor ??
    receipt.quote?.totalMinor ??
    receipt.observedSubtotalMinor ??
    null
  return (
    <StorefrontFeatureFrame>
      <section className="sf-feature-section sf-feature-receipt">
        <div className="sf-feature-wrap sf-feature-narrow">
          <p className="sf-feature-eyebrow">
            {receipt.kind === "order" ? "Order request" : "Service request"} ·{" "}
            {receipt.reference}
          </p>
          <h1
            className="sf-feature-title sf-feature-title--page"
            tabIndex={-1}
            ref={headingRef}
          >
            {copy.title}
          </h1>
          <p className="sf-feature-lead">{copy.next}</p>
          {lifecycle ? (
            <Timeline
              lifecycle={lifecycle}
              delivery={receipt.fulfilment === "delivery"}
            />
          ) : step >= 0 ? (
            <ol className="sf-feature-progress" aria-label="Progress">
              {steps.map((label, index) => (
                <li
                  key={label}
                  data-done={index <= step || undefined}
                  aria-current={index === step ? "step" : undefined}
                >
                  <span className="sf-feature-progress__dot" aria-hidden="true">
                    {index <= step ? (
                      <HugeiconsIcon
                        icon={CheckmarkCircle02Icon}
                        strokeWidth={2}
                      />
                    ) : null}
                  </span>
                  {label}
                </li>
              ))}
            </ol>
          ) : null}
          <p className="sf-feature-muted">
            Save this page to check progress. Keep the link private: anyone with
            it can see this request.
          </p>
          {message ? (
            <Alert
              variant={message.tone === "error" ? "destructive" : "default"}
              role={message.tone === "error" ? "alert" : "status"}
            >
              <AlertDescription>{message.text}</AlertDescription>
            </Alert>
          ) : null}
          {lifecycle === "cancelled" && receipt.cancelReason ? (
            <Alert className="sf-feature-note">
              <AlertTitle>Reason from the business</AlertTitle>
              <AlertDescription>{receipt.cancelReason}</AlertDescription>
            </Alert>
          ) : null}
          {receipt.staffResponse &&
          (receipt.stage === "declined" ||
            receipt.stage === "needs_information") ? (
            <Alert className="sf-feature-note">
              <AlertTitle>
                {receipt.stage === "declined"
                  ? "Reason from the business"
                  : "Question from the business"}
              </AlertTitle>
              <AlertDescription>{receipt.staffResponse}</AlertDescription>
            </Alert>
          ) : null}
          {receipt.stage === "needs_information" ? (
            <form
              className="sf-feature-reply"
              onSubmit={(event) => {
                event.preventDefault()
                if (!reply.trim()) return
                void run(
                  "reply",
                  () =>
                    adapter.reply({
                      token: receipt.token,
                      kind: receipt.kind,
                      reply: {
                        clientMessageId: replyId.current,
                        expectedRevision: receipt.revision,
                        body: reply.trim(),
                      },
                    }),
                  "Reply sent.",
                )
              }}
            >
              <Field>
                <FieldLabel htmlFor={ids.reply}>Your reply</FieldLabel>
                <Textarea
                  id={ids.reply}
                  rows={3}
                  maxLength={800}
                  value={reply}
                  onChange={(event) => setReply(event.target.value)}
                />
              </Field>
              <Button
                type="submit"
                className="sf-feature-primary"
                disabled={refreshing || busy !== null || !reply.trim()}
              >
                {busy === "reply" ? <Spinner /> : null}
                Send reply
              </Button>
            </form>
          ) : null}

          {receipt.quote &&
          receipt.quote.status === "ISSUED" &&
          !receipt.order ? (
            <div className="sf-feature-card-panel">
              <div className="sf-feature-panel-head">
                <h2 className="sf-feature-subtitle">Your quote</h2>
                {receipt.quote.expiresAt ? (
                  <span className="sf-feature-muted">
                    Valid until{" "}
                    {new Date(receipt.quote.expiresAt).toLocaleDateString(
                      "en-NG",
                      {
                        day: "numeric",
                        month: "short",
                        timeZone: "Africa/Lagos",
                      },
                    )}
                  </span>
                ) : null}
              </div>
              <ul className="sf-feature-summary-lines">
                {receipt.quote.lines.map((line) => (
                  <li key={`${line.name}-${line.option}`}>
                    <span>
                      {line.name}
                      {line.option && line.option !== line.name
                        ? ` · ${line.option}`
                        : ""}
                      {line.quantity ? ` × ${line.quantity}` : ""}
                    </span>
                    <span>
                      {formatMoney(
                        line.totalMinor,
                        receipt.quote?.currencyCode ?? receipt.currencyCode,
                      )}
                    </span>
                  </li>
                ))}
                {receipt.quote.feeMinor ? (
                  <li>
                    <span>Collection or delivery</span>
                    <span>
                      {formatMoney(
                        receipt.quote.feeMinor,
                        receipt.quote.currencyCode,
                      )}
                    </span>
                  </li>
                ) : null}
              </ul>
              <div className="sf-feature-total-row">
                <span>Total</span>
                <strong>
                  {formatMoney(
                    receipt.quote.totalMinor,
                    receipt.quote.currencyCode,
                  )}
                </strong>
              </div>
              {receipt.quote.note ? (
                <p className="sf-feature-muted">{receipt.quote.note}</p>
              ) : null}
              <div className="sf-feature-row-actions">
                {receipt.quote.acceptUrl ? (
                  <CommerceLink
                    className={buttonVariants({
                      size: "lg",
                      className: "sf-feature-primary",
                    })}
                    href={receipt.quote.acceptUrl}
                  >
                    Review and accept
                  </CommerceLink>
                ) : (
                  <p className="sf-feature-muted">
                    Use the quote link the business sent you to accept.
                  </p>
                )}
              </div>
              <form
                className="sf-feature-reply"
                onSubmit={(event) => {
                  event.preventDefault()
                  void run(
                    "decline",
                    () =>
                      adapter.declineQuote({
                        token: receipt.token,
                        versionId: receipt.quote?.versionId ?? "",
                        reason: declineReason,
                        clientMessageId: newClientId(),
                      }),
                    "Quote declined. The business has been told.",
                  )
                }}
              >
                <Field>
                  <FieldLabel htmlFor={ids.decline}>
                    Not for you? Tell the business why (optional)
                  </FieldLabel>
                  <Textarea
                    id={ids.decline}
                    rows={2}
                    maxLength={500}
                    value={declineReason}
                    onChange={(event) => setDeclineReason(event.target.value)}
                  />
                </Field>
                <Button
                  type="submit"
                  variant="outline"
                  disabled={refreshing || busy !== null}
                >
                  {busy === "decline" ? <Spinner /> : null}
                  Decline quote
                </Button>
              </form>
            </div>
          ) : null}

          {receipt.appointment ? (
            <ReceiptAppointment
              appointment={receipt.appointment}
              fallbackName={[
                ...new Set(receipt.lines.map((line) => line.name)),
              ].join(", ")}
            />
          ) : null}

          {order ? (
            <div className="sf-feature-card-panel">
              <div className="sf-feature-panel-head">
                <h2 className="sf-feature-subtitle">
                  Order {order.orderNumber}
                </h2>
                <Badge variant="secondary">
                  {lifecycle === "cancelled" ? "Cancelled" : payLabel}
                </Badge>
              </div>
              {totalChanged ? (
                <Alert className="sf-feature-note">
                  <AlertDescription>
                    The total changed to{" "}
                    {formatMoney(order.totalMinor, order.currencyCode)}. Review
                    the new total before paying.
                  </AlertDescription>
                </Alert>
              ) : null}
              {order.subtotalMinor !== undefined ? (
                <div className="sf-feature-total-row sf-feature-total-row--quiet">
                  <span>Items subtotal</span>
                  <span>
                    {formatMoney(order.subtotalMinor, order.currencyCode)}
                  </span>
                </div>
              ) : null}
              {receipt.fulfilment === "delivery" ||
              (order.deliveryFeeMinor ?? 0) > 0 ? (
                <div className="sf-feature-total-row sf-feature-total-row--quiet">
                  <span>Delivery</span>
                  <span>
                    {order.deliveryFeeMinor === undefined
                      ? "To be confirmed"
                      : order.deliveryFeeMinor === 0
                        ? `Free (${formatMoney(0, order.currencyCode)})`
                        : formatMoney(
                            order.deliveryFeeMinor,
                            order.currencyCode,
                          )}
                  </span>
                </div>
              ) : null}
              <div className="sf-feature-total-row">
                <span>Total</span>
                <strong>
                  {formatMoney(order.totalMinor, order.currencyCode)}
                </strong>
              </div>
              {order.paidMinor > 0 ? (
                <div className="sf-feature-total-row sf-feature-total-row--quiet">
                  <span>Paid</span>
                  <span>
                    {formatMoney(order.paidMinor, order.currencyCode)}
                  </span>
                </div>
              ) : null}
              {lifecycle === "cancelled" ? (
                <output className="sf-feature-muted sf-feature-block">
                  Nothing to pay. This order was cancelled.
                </output>
              ) : (
                <>
                  <div className="sf-feature-total-row">
                    <span>Amount due</span>
                    <strong>
                      {formatMoney(
                        order.paymentStatus === "PAID" ? 0 : order.balanceMinor,
                        order.currencyCode,
                      )}
                    </strong>
                  </div>
                  <output className="sf-feature-muted sf-feature-block">
                    {paymentState(order)}
                  </output>
                </>
              )}
              {receipt.payment && lifecycle !== "cancelled" ? (
                <div className="sf-feature-pay">
                  <h3 className="sf-feature-subtitle">Pay by bank transfer</h3>
                  <dl className="sf-feature-facts sf-feature-pay__facts">
                    <dt>Bank</dt>
                    <dd>{receipt.payment.bankName}</dd>
                    <dt>Account name</dt>
                    <dd>{receipt.payment.accountName}</dd>
                    <dt>Account number</dt>
                    <dd className="sf-feature-pay__copy">
                      <strong>{receipt.payment.accountNumber}</strong>
                      <CopyButton
                        value={receipt.payment.accountNumber}
                        label="account number"
                      />
                    </dd>
                    <dt>Amount</dt>
                    <dd className="sf-feature-pay__copy">
                      <strong>
                        {formatMoney(
                          receipt.payment.amountMinor,
                          receipt.payment.currencyCode,
                        )}
                      </strong>
                      <CopyButton
                        value={(receipt.payment.amountMinor / 100).toFixed(
                          receipt.payment.amountMinor % 100 ? 2 : 0,
                        )}
                        label="amount"
                      />
                    </dd>
                  </dl>
                  {order.paymentReport?.status === "SUBMITTED" ? (
                    <p className="sf-feature-muted">
                      You told the business you've paid. They'll confirm once it
                      arrives.
                    </p>
                  ) : adapter.claimPayment && !claimOpen ? (
                    <Button
                      type="button"
                      size="lg"
                      className="sf-feature-primary"
                      disabled={refreshing || busy !== null}
                      onClick={() => setClaimOpen(true)}
                    >
                      I've paid
                    </Button>
                  ) : adapter.claimPayment ? (
                    <form
                      className="sf-feature-reply"
                      onSubmit={(event) => {
                        event.preventDefault()
                        const claim = adapter.claimPayment
                        if (!claim) return
                        const form = new FormData()
                        form.set("token", receipt.token)
                        form.set("kind", receipt.kind)
                        if (claimFile) form.set("receipt", claimFile)
                        void run(
                          "claim",
                          () => claim(form),
                          "Thanks. The business has been told you've paid.",
                        )
                      }}
                    >
                      <Field>
                        <FieldLabel htmlFor={ids.proof}>
                          Payment receipt (optional)
                        </FieldLabel>
                        <FieldDescription>
                          A screenshot or PDF of the transfer helps the business
                          find it faster.
                        </FieldDescription>
                        <Input
                          id={ids.proof}
                          type="file"
                          accept="image/jpeg,image/png,image/webp,application/pdf"
                          onChange={(event) =>
                            setClaimFile(event.target.files?.[0] ?? null)
                          }
                        />
                      </Field>
                      <div className="sf-feature-row-actions">
                        <Button
                          type="submit"
                          className="sf-feature-primary"
                          disabled={refreshing || busy !== null}
                        >
                          {busy === "claim" ? <Spinner /> : null}
                          Tell the business I've paid
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={busy !== null}
                          onClick={() => {
                            setClaimOpen(false)
                            setClaimFile(null)
                          }}
                        >
                          Not yet
                        </Button>
                      </div>
                    </form>
                  ) : null}
                </div>
              ) : receipt.paymentExpired &&
                order.paymentStatus !== "PAID" &&
                lifecycle !== "cancelled" ? (
                <p className="sf-feature-muted">
                  The payment details expired. Message the business for new
                  ones.
                </p>
              ) : null}
              {!receipt.payment &&
              receipt.paymentUrl &&
              order.paymentStatus !== "PAID" ? (
                <CommerceLink
                  className={buttonVariants({
                    size: "lg",
                    className: "sf-feature-primary",
                  })}
                  href={receipt.paymentUrl}
                >
                  Review and pay{" "}
                  {formatMoney(order.balanceMinor, order.currencyCode)}
                </CommerceLink>
              ) : null}
            </div>
          ) : null}

          <div className="sf-feature-card-panel">
            <h2 className="sf-feature-subtitle">
              {receipt.kind === "order" ? "What you asked for" : "Your request"}
            </h2>
            <ul className="sf-feature-summary-lines">
              {receipt.lines.map((line) => (
                <li key={line.key}>
                  <span>
                    {line.itemId ? (
                      <CommerceLink
                        className="sf-feature-link"
                        href={href(storefrontItemHref(line.itemId))}
                      >
                        {line.name}
                      </CommerceLink>
                    ) : (
                      line.name
                    )}
                    {line.option ? ` · ${line.option}` : ""}
                    {` × ${line.quantity}${line.unitLabel ? ` ${line.unitLabel}` : ""}`}
                    {line.preorder ? (
                      <span className="sf-feature-muted"> · Request ahead</span>
                    ) : null}
                  </span>
                  <span>
                    {line.unitPriceMinor === null
                      ? "To quote"
                      : formatMoney(line.unitPriceMinor, receipt.currencyCode)}
                  </span>
                </li>
              ))}
            </ul>
            {!receipt.order && total !== null && receipt.kind === "order" ? (
              <div className="sf-feature-total-row">
                <span>Subtotal (before confirmation)</span>
                <strong>{formatMoney(total, receipt.currencyCode)}</strong>
              </div>
            ) : null}
            {!receipt.order &&
            receipt.kind === "order" &&
            receipt.fulfilment === "delivery" ? (
              <div className="sf-feature-total-row sf-feature-total-row--quiet">
                <span>Delivery</span>
                <span>To be confirmed</span>
              </div>
            ) : null}
            <Separator />
            <dl className="sf-feature-facts">
              {receipt.fulfilment ? (
                <>
                  <dt>Getting it</dt>
                  <dd>
                    {receipt.fulfilment === "delivery"
                      ? receipt.deliveryAddress?.trim()
                        ? `Delivery to ${receipt.deliveryAddress}`
                        : "Delivery. Address to be confirmed"
                      : "Pick up"}
                  </dd>
                </>
              ) : null}
              {receipt.kind === "order" &&
              aheadLines &&
              receipt.preferredDate ? (
                <>
                  <dt>Requested ahead</dt>
                  <dd>
                    For {formatPreferredDate(receipt.preferredDate)}.{" "}
                    <span className="sf-feature-muted">
                      {receipt.order
                        ? "The business confirmed this order."
                        : "Awaiting availability."}
                    </span>
                  </dd>
                </>
              ) : receipt.preferredDate && preferences.preferredTime ? (
                <>
                  <dt>Preferred time</dt>
                  <dd>
                    {formatPreferredDate(receipt.preferredDate)},{" "}
                    {preferences.preferredTime}
                    {preferences.preferenceTimezone
                      ? ` (${zoneLabel(preferences.preferenceTimezone)})`
                      : ""}
                    .{" "}
                    <span className="sf-feature-muted">
                      {isLiveAppointment(receipt.appointment?.status)
                        ? "Your requested time, not the booked time."
                        : "Requested time. The business confirms the booking."}
                    </span>
                  </dd>
                </>
              ) : receipt.preferredDate ? (
                <>
                  <dt>Preferred date</dt>
                  <dd>
                    {new Date(
                      `${receipt.preferredDate}T12:00:00Z`,
                    ).toLocaleDateString("en-NG", {
                      weekday: "short",
                      day: "numeric",
                      month: "long",
                      timeZone: "Africa/Lagos",
                    })}
                    <span className="sf-feature-muted">
                      {preferredDateNote(receipt.appointment?.status)}
                    </span>
                  </dd>
                </>
              ) : null}
              {receipt.collectionAddress ? (
                <>
                  <dt>Collect from</dt>
                  <dd>{receipt.collectionAddress}</dd>
                </>
              ) : null}
              {receipt.details ? (
                <>
                  <dt>Details</dt>
                  <dd>{receipt.details}</dd>
                </>
              ) : null}
              <dt>Sent</dt>
              <dd>
                {new Date(receipt.createdAt).toLocaleString("en-NG", {
                  day: "numeric",
                  month: "short",
                  hour: "numeric",
                  minute: "2-digit",
                  timeZone: "Africa/Lagos",
                })}
              </dd>
            </dl>
          </div>

          {receipt.messages.length ? (
            <div className="sf-feature-card-panel">
              <h2 className="sf-feature-subtitle">Messages</h2>
              <ul className="sf-feature-messages">
                {receipt.messages.map((entry) => (
                  <li key={entry.id} data-author={entry.author}>
                    <span className="sf-feature-muted">
                      {entry.author === "business"
                        ? receipt.businessName
                        : "You"}
                    </span>
                    <p>{entry.body}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="sf-feature-row-actions">
            {whatsappDraft ? (
              <CommerceLink
                className={buttonVariants({ variant: "outline" })}
                href={whatsappDraft}
                target="_blank"
                rel="noreferrer"
              >
                <HugeiconsIcon icon={WhatsappIcon} strokeWidth={1.8} />
                Message the business
              </CommerceLink>
            ) : null}
            {receipt.canLinkToAccount ? (
              <Button
                variant="outline"
                disabled={refreshing || busy !== null}
                onClick={() =>
                  void run(
                    "link",
                    () => adapter.linkReceipt(receipt.token),
                    "Added to your account.",
                  )
                }
              >
                Add to my account
              </Button>
            ) : null}
            {receipt.stage === "received" ||
            receipt.stage === "needs_information" ? (
              <>
                <Button
                  variant="ghost"
                  disabled={refreshing || busy !== null}
                  onClick={() => setConfirmWithdraw(true)}
                >
                  Withdraw request
                </Button>
                <AlertDialog
                  open={confirmWithdraw}
                  onOpenChange={setConfirmWithdraw}
                >
                  <AlertDialogContent
                    className="sf-feature-portal"
                    style={themeStyle}
                  >
                    <AlertDialogTitle className="sf-feature-subtitle">
                      Withdraw {receipt.reference}?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      {receipt.businessName} will stop working on it. You can
                      send a new request later.
                    </AlertDialogDescription>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Keep it</AlertDialogCancel>
                      <Button
                        variant="destructive"
                        onClick={() => {
                          setConfirmWithdraw(false)
                          void run(
                            "withdraw",
                            () =>
                              adapter.withdraw({
                                token: receipt.token,
                                kind: receipt.kind,
                                expectedRevision: receipt.revision,
                              }),
                            "Request withdrawn.",
                          )
                        }}
                      >
                        Withdraw
                      </Button>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </>
            ) : null}
            <CommerceLink
              className={buttonVariants({ variant: "ghost" })}
              href={href("/")}
            >
              Back to {receipt.businessName}
            </CommerceLink>
          </div>
        </div>
      </section>
    </StorefrontFeatureFrame>
  )
}
