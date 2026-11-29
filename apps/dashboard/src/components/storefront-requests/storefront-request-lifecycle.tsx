"use client"

import { CustomerMessageEditor } from "@/components/business-banking/customer-message-editor"
import { PaymentReportReview } from "@/components/business-banking/payment-report-review"
import { ConfirmAlert } from "@/components/forms/confirm-alert"
import { useTRPC } from "@/trpc/client"
import type { AppRouter } from "@ewatrade/api/trpc/routers/_app"
import {
  type StorefrontCustomerEmailKind,
  type StorefrontLifecycle,
  storefrontLifecycleLabels,
} from "@ewatrade/storefront-contracts/lifecycle"
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Field,
  FieldError,
  FieldLabel,
  Spinner,
  Textarea,
  buttonVariants,
  cn,
} from "@ewatrade/ui"
import { Copy01Icon, Mail01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useMutation } from "@tanstack/react-query"
import type { inferRouterOutputs } from "@trpc/server"
import Link from "next/link"
import { useId, useState } from "react"
import { money } from "./storefront-requests-model"

type Outputs = inferRouterOutputs<AppRouter>["storefrontRequests"]
export type LifecycleDetail = Pick<
  Outputs["service"],
  | "kind"
  | "requestId"
  | "lifecycle"
  | "readyAt"
  | "cancelReason"
  | "receiptUrl"
  | "share"
  | "payment"
  | "claimRejected"
  | "bankDetailsMissing"
  | "serviceJobId"
  | "bankSetupHref"
  | "linkBlocked"
  | "canEmail"
  | "customerEmail"
  | "suggestedEmailKind"
  | "emails"
> & {
  order: {
    id: string
    orderNumber: string
    paymentStatus: string
    balanceMinor: number
    currencyCode: string
  } | null
}

const BANK_DETAILS_HREF = "/finance/accounts?financeSheet=bank-details"

const emailLabels: Record<StorefrontCustomerEmailKind, string> = {
  request_received: "Request received",
  approved: "Approved, with payment details",
  payment_claim_received: "Payment notice received",
  payment_confirmed: "Payment confirmed",
  payment_claim_rejected: "Payment not received",
  ready_for_pickup: "Ready for pickup",
  out_for_delivery: "On its way",
  completed: "Completed",
  declined: "Declined",
  cancelled: "Cancelled",
  quote_sent: "Quote sent",
}

export function lifecycleTone(status: StorefrontLifecycle) {
  return cn(
    "rounded-full border-transparent",
    status === "submitted" || status === "payment_claimed"
      ? "bg-info text-info-foreground"
      : "bg-[var(--neutral)] text-[var(--neutral-foreground)]",
  )
}

export function LifecycleBadge({ status }: { status: StorefrontLifecycle }) {
  return (
    <Badge className={cn("w-fit", lifecycleTone(status))}>
      {storefrontLifecycleLabels[status]}
    </Badge>
  )
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong."
}

/**
 * After review: payment link and claim, ready, completed, cancel, the receipt
 * link with a WhatsApp draft, and "Notify by email". Every action re-reads the
 * request on the server; this panel only reflects what it returns.
 */
export function StorefrontRequestLifecycle({
  detail,
  customerName,
  timeZone,
  onChanged,
}: {
  detail: LifecycleDetail
  customerName: string
  timeZone: string
  onChanged: () => Promise<unknown> | undefined
}) {
  const trpc = useTRPC()
  const target = { kind: detail.kind, requestId: detail.requestId }
  const [reviewing, setReviewing] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const done = {
    onSuccess: () => {
      setError(null)
      void onChanged()
    },
    onError: (failure: unknown) => setError(errorText(failure)),
  }
  const link = useMutation(
    trpc.storefrontRequests.createPaymentLink.mutationOptions(done),
  )
  const ready = useMutation(
    trpc.storefrontRequests.markReady.mutationOptions(done),
  )
  const complete = useMutation(
    trpc.storefrontRequests.complete.mutationOptions(done),
  )
  const status = detail.lifecycle
  const order = detail.order
  const payment = detail.payment
  const closed =
    status === "completed" ||
    status === "cancelled" ||
    status === "declined" ||
    status === "withdrawn"
  const busy = link.isPending || ready.isPending || complete.isPending
  return (
    <section className="grid gap-3" aria-label="Order progress">
      {error ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {status === "cancelled" && detail.cancelReason ? (
        <p className="text-sm text-muted-foreground">
          Cancelled: {detail.cancelReason}
        </p>
      ) : null}
      {order && !closed ? (
        <div className="grid gap-3 rounded-[var(--ui-radius-surface)] border border-border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b className="font-medium">Payment</b>
            <LifecycleBadge status={status} />
          </div>
          {payment &&
          (status === "awaiting_payment" || status === "payment_claimed") ? (
            <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Bank</dt>
              <dd>
                {payment.bankName} · {payment.accountNumber}
              </dd>
              <dt className="text-muted-foreground">Amount</dt>
              <dd className="tabular-nums">
                {money(order.balanceMinor, order.currencyCode)}
              </dd>
              <dt className="text-muted-foreground">Link</dt>
              <dd>
                {payment.expired
                  ? "Expired"
                  : `Open until ${new Date(payment.expiresAt).toLocaleString(
                      "en-NG",
                      { dateStyle: "medium", timeStyle: "short", timeZone },
                    )}`}
              </dd>
            </dl>
          ) : null}
          {detail.bankDetailsMissing ? (
            <Alert>
              <AlertTitle>Add bank details to send a payment link</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center gap-2">
                The order is approved. Customers pay by bank transfer once you
                add the account they should pay into.
                <Link
                  className={buttonVariants({ size: "sm", variant: "outline" })}
                  href={detail.bankSetupHref ?? BANK_DETAILS_HREF}
                >
                  {detail.bankSetupHref === "/finance"
                    ? "Set up finance first"
                    : "Add bank details"}
                </Link>
              </AlertDescription>
            </Alert>
          ) : null}
          {status === "payment_claimed" && payment?.reportId ? (
            <p className="text-sm">
              {customerName} says they've paid
              {payment.claimedAmountMinor !== null
                ? ` ${money(payment.claimedAmountMinor, order.currencyCode)}`
                : ""}
              {payment.receiptAvailable ? " and attached a receipt." : "."}
            </p>
          ) : null}
          {detail.claimRejected && status === "awaiting_payment" ? (
            <p className="text-sm text-muted-foreground">
              You marked the last payment as not received. The customer can
              report it again from their receipt.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {status === "payment_claimed" && payment?.reportId ? (
              <Button onClick={() => setReviewing((value) => !value)}>
                {reviewing ? "Hide payment check" : "Check payment"}
              </Button>
            ) : null}
            {(!payment || payment.expired) &&
            !detail.bankDetailsMissing &&
            order.paymentStatus !== "PAID" ? (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => link.mutate(target)}
              >
                {link.isPending ? <Spinner /> : null}
                {payment?.expired
                  ? "Send a new payment link"
                  : "Create payment link"}
              </Button>
            ) : null}
            {status !== "ready" ? (
              <Button
                variant={status === "paid" ? "default" : "outline"}
                disabled={busy}
                onClick={() => ready.mutate(target)}
              >
                {ready.isPending ? <Spinner /> : null}
                Mark ready
              </Button>
            ) : null}
            {detail.serviceJobId ? (
              <Link
                className={buttonVariants({
                  variant: status === "ready" ? "default" : "outline",
                })}
                href={`/services?serviceSheet=job&jobId=${encodeURIComponent(detail.serviceJobId)}`}
              >
                Open service job to complete
              </Link>
            ) : (
              <Button
                variant={status === "ready" ? "default" : "outline"}
                disabled={busy}
                onClick={() => complete.mutate(target)}
              >
                {complete.isPending ? <Spinner /> : null}
                Mark completed
              </Button>
            )}
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setCancelling(true)}
            >
              Cancel order
            </Button>
          </div>
          {reviewing && payment?.reportId ? (
            <div>
              <PaymentReportReview
                reportId={payment.reportId}
                timeZone={timeZone}
                onReviewed={() => {
                  setReviewing(false)
                  return onChanged()
                }}
                onClose={() => setReviewing(false)}
              />
            </div>
          ) : null}
          {order.id ? (
            <Link
              className="text-sm underline underline-offset-4"
              href={`/sales/orders/${order.id}`}
            >
              Open order {order.orderNumber}
            </Link>
          ) : null}
        </div>
      ) : null}
      <ShareBox detail={detail} customerName={customerName} />
      {detail.canEmail ? (
        <EmailBox detail={detail} onChanged={onChanged} />
      ) : null}
      {cancelling ? (
        <CancelDialog
          target={target}
          customerName={customerName}
          onClose={() => setCancelling(false)}
          onDone={() => {
            setCancelling(false)
            void onChanged()
          }}
        />
      ) : null}
    </section>
  )
}

function ShareBox({
  detail,
  customerName,
}: {
  detail: LifecycleDetail
  customerName: string
}) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">Message {customerName}</h3>
        {detail.receiptUrl ? (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              void navigator.clipboard
                ?.writeText(detail.receiptUrl ?? "")
                .then(() => {
                  setCopied(true)
                  setTimeout(() => setCopied(false), 2000)
                })
            }}
          >
            <HugeiconsIcon icon={Copy01Icon} data-icon="inline-start" />
            {copied ? "Copied" : "Copy receipt link"}
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">
            No receipt link: the website isn't published.
          </span>
        )}
      </div>
      <CustomerMessageEditor
        key={detail.share.copyText}
        initialText={detail.share.copyText}
        whatsappUrl={detail.share.whatsappUrl}
        recipient={customerName}
        noPhoneNote="This request has no WhatsApp number."
      />
    </div>
  )
}

function EmailBox({
  detail,
  onChanged,
}: {
  detail: LifecycleDetail
  onChanged: () => Promise<unknown> | undefined
}) {
  const trpc = useTRPC()
  const send = useMutation(
    trpc.storefrontRequests.notifyByEmail.mutationOptions({
      onSettled: () => void onChanged(),
    }),
  )
  const kind = detail.suggestedEmailKind
  if (!kind) return null
  const last = detail.emails.find((row) => row.emailKind === kind)
  const sent = last?.status === "sent"
  const failed = last && last.status !== "sent"
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Button
        size="sm"
        variant="outline"
        disabled={send.isPending || sent}
        onClick={() =>
          send.mutate({
            kind: detail.kind,
            requestId: detail.requestId,
            emailKind: kind,
          })
        }
      >
        {send.isPending ? (
          <Spinner />
        ) : (
          <HugeiconsIcon icon={Mail01Icon} data-icon="inline-start" />
        )}
        {sent ? "Sent" : failed ? "Failed — retry" : "Notify by email"}
      </Button>
      <span className="text-muted-foreground">
        {emailLabels[kind]} to {detail.customerEmail}
        {sent && last
          ? ` · ${new Date(last.at).toLocaleString("en-NG", {
              dateStyle: "medium",
              timeStyle: "short",
            })}`
          : ""}
      </span>
      {send.error ? (
        <span className="text-destructive">{errorText(send.error)}</span>
      ) : null}
    </div>
  )
}

function CancelDialog({
  target,
  customerName,
  onClose,
  onDone,
}: {
  target: { kind: "order" | "service"; requestId: string }
  customerName: string
  onClose: () => void
  onDone: () => void
}) {
  const trpc = useTRPC()
  const id = useId()
  const [reason, setReason] = useState("")
  const [clientMessageId] = useState(() => crypto.randomUUID())
  const cancel = useMutation(
    trpc.storefrontRequests.cancel.mutationOptions({ onSuccess: onDone }),
  )
  return (
    <ConfirmAlert
      open
      title={`Cancel ${customerName}’s order?`}
      description={`${customerName} sees your reason on their receipt. Reserved stock is released.`}
      action="Cancel order"
      cancelLabel="Keep order"
      danger
      pending={cancel.isPending}
      disabled={reason.trim().length < 3}
      onCancel={onClose}
      onConfirm={() =>
        cancel.mutate({ ...target, reason: reason.trim(), clientMessageId })
      }
    >
      <Field data-invalid={cancel.isError ? true : undefined}>
        <FieldLabel htmlFor={id}>Reason</FieldLabel>
        <Textarea
          id={id}
          rows={3}
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
        {cancel.isError ? (
          <FieldError>{errorText(cancel.error)}</FieldError>
        ) : null}
      </Field>
    </ConfirmAlert>
  )
}
