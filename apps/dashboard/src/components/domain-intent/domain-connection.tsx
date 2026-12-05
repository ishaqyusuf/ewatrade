"use client"

import { useTRPC } from "@/trpc/client"
import { readPollInterval } from "@/trpc/query-read-errors"
import { useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { DomainBrowser } from "./domain-browser"
import { connectionProblem, connectionStage } from "./model"
import "./domain-intent.css"

/** Same bounds as the Domains progress sheet: 5 s while visible, 10 min max. */
const CHECK_WINDOW_MS = 10 * 60_000
const POLL_MS = 5_000

/**
 * After Paystack: paid → registering → pointing to your store → HTTPS → live,
 * driven by the real order and store-connection status. Polls only while the
 * tab is visible and only inside the check window; then it says the work
 * carries on in the background.
 */
export function DomainConnection({
  intentId,
  storeName,
  onDone,
}: {
  intentId: string
  storeName?: string | null
  onDone: () => void
}) {
  const trpc = useTRPC()
  const [since, setSince] = useState(() => Date.now())
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = setTimeout(
      () => setTick((value) => value + 1),
      CHECK_WINDOW_MS - (Date.now() - since) + 50,
    )
    return () => clearTimeout(timer)
  }, [since])
  const windowOpen = () => Date.now() - since <= CHECK_WINDOW_MS

  const intent = useQuery({
    ...trpc.domainIntent.current.queryOptions({ intentId }),
    retry: false,
    refetchIntervalInBackground: false,
    refetchInterval: (query) => {
      const order = query.state.data?.order
      if (
        !windowOpen() ||
        order?.registrationStatus === "REGISTERED" ||
        order?.registrationStatus === "FAILED" ||
        order?.paymentStatus === "REFUNDED"
      )
        return false
      return readPollInterval(
        query.state.error,
        order?.registrationStatus === "UNCERTAIN" ? 30_000 : POLL_MS,
      )
    },
  })
  const order = intent.data?.order ?? null
  const domain = intent.data?.domain ?? ""
  const registered = order?.registrationStatus === "REGISTERED"
  const connections = useQuery({
    ...trpc.domains.list.queryOptions({}),
    enabled: registered,
    refetchIntervalInBackground: false,
    refetchInterval: (query) => {
      const row = query.state.data?.find((d) => d.hostname === domain)
      if (!windowOpen() || row?.status === "ACTIVE" || row?.status === "FAILED")
        return false
      return readPollInterval(query.state.error, POLL_MS)
    },
  })
  const connection =
    connections.data?.find((d) => d.hostname === domain) ?? null
  const input = {
    paymentStatus: order?.paymentStatus,
    registrationStatus: order?.registrationStatus,
    connectionStatus: connection?.status,
  }
  const stage = connectionStage(input)
  const problem = connectionProblem(input)
  const live = stage >= 5
  const stopped = !live && !windowOpen()
  const unpaid =
    order &&
    (order.paymentStatus === "CREATED" || order.paymentStatus === "PENDING") &&
    order.checkoutUrl
      ? order.checkoutUrl
      : null

  if (intent.isPending)
    return (
      <div className="dx">
        <div className="dx-page">
          <p className="dx-status">
            <span className="dx-spin" aria-hidden="true" /> Checking your
            payment…
          </p>
        </div>
      </div>
    )

  if (!intent.data)
    return (
      <div className="dx">
        <div className="dx-page">
          <section className="dx-left">
            <h1 className="dx-title">We couldn’t find this payment</h1>
            <p className="dx-lede">
              It may belong to another of your businesses. Switch business from
              the menu, or continue to your dashboard.
            </p>
            <button type="button" className="dx-cta" onClick={onDone}>
              Continue to dashboard
            </button>
          </section>
        </div>
      </div>
    )

  const heading = live
    ? `${domain} is live`
    : problem === "refunded" ||
        problem === "refund_pending" ||
        problem === "failed"
      ? `${domain} couldn’t be registered`
      : problem === "review"
        ? "We’re confirming your domain"
        : problem === "payment_failed"
          ? "Your payment didn’t go through"
          : stopped
            ? "We’ll keep going in the background"
            : stage === 0
              ? "Confirming your payment"
              : `Connecting ${domain}`
  const message = live
    ? "Your store now opens at your own domain, with HTTPS on."
    : problem === "refunded"
      ? "Your payment was refunded."
      : problem === "refund_pending"
        ? "Your refund is on the way."
        : problem === "failed"
          ? "Our team will look at it and contact you."
          : problem === "review"
            ? "The registry hasn’t confirmed it yet. Your order is held for review and you won’t be charged again."
            : problem === "payment_failed"
              ? "Nothing was charged. You can try the payment again."
              : problem === "connection_failed"
                ? "The domain is yours. Connecting it needs a look — see Settings → Domains."
                : stopped
                  ? "This can take a while. Your store stays open on its free address, and we’ll email you when the domain is live."
                  : "You can leave this page. It carries on without you."

  return (
    <div className="dx">
      <div className="dx-page">
        <section className="dx-left">
          <p className="dx-eyebrow">
            {live ? "Done" : stage === 0 ? "Payment" : "Paid"}
          </p>
          <h1 className="dx-title" aria-live="polite">
            {heading}
          </h1>
          <p className="dx-lede">{message}</p>
          <div>
            <div className="dx-actions">
              <button
                type="button"
                className={live || stopped || problem ? "dx-cta" : "dx-line"}
                onClick={onDone}
              >
                {live ? "Go to your dashboard" : "Continue to dashboard"}
              </button>
              {stopped && !problem ? (
                <button
                  type="button"
                  className="dx-line"
                  onClick={() => {
                    setSince(Date.now())
                    void intent.refetch()
                    if (registered) void connections.refetch()
                  }}
                >
                  Check again
                </button>
              ) : null}
              {unpaid && problem === "payment_failed" ? (
                <button
                  type="button"
                  className="dx-line"
                  onClick={() => window.location.assign(unpaid)}
                >
                  Try payment again
                </button>
              ) : null}
            </div>
          </div>
        </section>
        <aside className="dx-right" aria-label="Your store at its new address">
          <DomainBrowser
            domain={domain}
            storeName={storeName}
            mode={live ? { kind: "live" } : { kind: "connecting", stage }}
          />
        </aside>
      </div>
    </div>
  )
}
