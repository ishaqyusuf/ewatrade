"use client"

import { useTRPC } from "@/trpc/client"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type FormEvent, useState } from "react"
import { type BrowserMode, DomainBrowser, DxIcon } from "./domain-browser"
import {
  type CheckoutView,
  DOMAIN_YEARS,
  type DomainIntent,
  type DomainResultView,
  checkoutView,
  formatMoney,
} from "./model"
import "./domain-intent.css"

type Step = "review" | "owner"

export type DomainPaymentExit = "dashboard" | "later" | "cancelled"

/**
 * Review → owner details → pay for one saved domain intent. Used by the
 * end-of-onboarding page (`/setup/domain`) and the Settings → Domains sheet.
 * Charges only through `domainIntent.startCheckout`, which re-checks the name
 * first and reuses an open checkout, so a double click never pays twice.
 */
export function DomainPayment({
  intentId: initialIntentId,
  surface,
  storeName,
  onExit,
  onPaid,
  onSearchAgain,
  onIntentChange,
}: {
  intentId: string
  surface: "page" | "sheet"
  storeName?: string | null
  onExit: (reason: DomainPaymentExit) => void
  onPaid: (input: { intentId: string; orderId: string | null }) => void
  /** Settings only: go back to the Domains search with this name. */
  onSearchAgain?: (domain: string) => void
  /** A close match replaced the request: keep the URL on the new one. */
  onIntentChange?: (intentId: string) => void
}) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const [intentId, setIntentId] = useState(initialIntentId)
  const [step, setStep] = useState<Step>("review")
  const [view, setView] = useState<CheckoutView | null>(null)
  const [accepted, setAccepted] = useState(false)
  const [error, setError] = useState("")
  const intentQuery = useQuery({
    ...trpc.domainIntent.current.queryOptions({ intentId }),
    retry: false,
  })
  const versions = useQuery(trpc.domainIntent.versions.queryOptions())
  const profile = useQuery(trpc.domains.registrantProfile.queryOptions())
  const intent = intentQuery.data ?? null
  const priceSearch = useQuery({
    ...trpc.domainSearch.search.queryOptions({
      query: intent?.domain ?? "",
      tld: intent?.tld ?? "com.ng",
    }),
    enabled: Boolean(intent && intent.status !== "PAID" && !intent.order),
    retry: false,
    staleTime: 5 * 60_000,
  })
  const searched =
    priceSearch.data?.status === "ok"
      ? (priceSearch.data.results.find((r) => r.domain === intent?.domain) ??
        null)
      : null
  const price = intent?.order?.amount ?? searched?.price ?? null
  const renewal = searched?.renewal ?? null

  const refresh = () =>
    queryClient.invalidateQueries(trpc.domainIntent.pathFilter())

  const checkout = useMutation(
    trpc.domainIntent.startCheckout.mutationOptions({
      onError: (cause) => setError(cause.message),
      onSuccess: (result) => {
        const next = checkoutView(result)
        if (next.kind === "redirect") {
          window.location.assign(next.url)
          return
        }
        if (next.kind === "paid") {
          onPaid({ intentId, orderId: next.orderId })
          return
        }
        if (next.kind === "needs_registrant") {
          setStep("owner")
          setError("Add the domain owner’s details first.")
          return
        }
        setView(next)
        void refresh()
      },
    }),
  )
  const saveOwner = useMutation(
    trpc.domainIntent.saveRegistrant.mutationOptions({
      onError: (cause) => setError(cause.message),
      onSuccess: async () => {
        await queryClient.invalidateQueries({
          queryKey: trpc.domains.registrantProfile.queryKey(),
        })
        pay()
      },
    }),
  )
  const close = useMutation(
    trpc.domainIntent.close.mutationOptions({
      onError: (cause) => setError(cause.message),
    }),
  )
  const createIntent = useMutation(trpc.domainIntent.create.mutationOptions())
  const claim = useMutation(
    trpc.domainIntent.claimForCurrentBusiness.mutationOptions(),
  )
  const switching = createIntent.isPending || claim.isPending
  const busy =
    checkout.isPending || saveOwner.isPending || close.isPending || switching

  function pay() {
    if (!versions.data || checkout.isPending) return
    setError("")
    checkout.mutate({
      intentId,
      surface: "dashboard",
      termsVersion: versions.data.termsVersion,
    })
  }

  async function pickSuggestion(suggestion: DomainResultView) {
    if (!intent || switching) return
    setError("")
    try {
      const created = await createIntent.mutateAsync({
        checked: true,
        domain: suggestion.domain,
        source: intent.source,
      })
      if (created.status !== "ok")
        throw new Error(
          created.status === "invalid"
            ? created.message
            : "Domains aren’t available right now.",
        )
      const claimed = await claim.mutateAsync({ token: created.token })
      // The old name can't be bought; close it so only one request stays open.
      await close
        .mutateAsync({ action: "cancel", intentId: intent.id })
        .catch(() => undefined)
      setIntentId(claimed.id)
      onIntentChange?.(claimed.id)
      setView(null)
      setStep("review")
      setAccepted(false)
      await refresh()
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "That name couldn’t be saved. Try again.",
      )
    }
  }

  function exitWith(action: "pay_later" | "cancel") {
    if (!intent) return onExit("dashboard")
    close
      .mutateAsync({ action, intentId: intent.id })
      .then(() => {
        void refresh()
        onExit(action === "pay_later" ? "later" : "cancelled")
      })
      // The error is shown by the mutation's onError.
      .catch(() => undefined)
  }

  function submitOwner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!versions.data) return
    setError("")
    const data = new FormData(event.currentTarget)
    const text = (key: string) => String(data.get(key) ?? "").trim()
    saveOwner.mutate({
      addressLine1: text("addressLine1"),
      addressLine2: text("addressLine2") || null,
      city: text("city"),
      companyName: text("companyName") || null,
      consentVersion: versions.data.consentVersion,
      countryCode: text("countryCode") || "NG",
      email: text("email"),
      firstName: text("firstName"),
      lastName: text("lastName"),
      phoneCountryCode: text("phoneCountryCode") || "234",
      phoneNumber: text("phoneNumber").replace(/\D/g, ""),
      postalCode: text("postalCode") || null,
      region: text("region"),
    })
  }

  if (intentQuery.isPending)
    return (
      <Frame
        surface={surface}
        domain=""
        storeName={storeName}
        mode={{ kind: "loading" }}
      >
        <p className="dx-status">
          <span className="dx-spin" aria-hidden="true" /> Loading your domain…
        </p>
      </Frame>
    )
  if (!intent)
    return (
      <Frame
        surface={surface}
        domain=""
        storeName={storeName}
        mode={{ kind: "idle" }}
      >
        <h1 className="dx-title">We couldn’t find this domain</h1>
        <p className="dx-lede">
          {intentQuery.error?.message ??
            "It may belong to another of your businesses. Switch business from the menu, or continue to your dashboard."}
        </p>
        <div className="dx-actions">
          <button
            type="button"
            className="dx-cta"
            onClick={() => onExit("dashboard")}
          >
            Continue to dashboard
          </button>
        </div>
      </Frame>
    )

  const domain = intent.domain
  const takenEarly =
    !view &&
    intent.status !== "AWAITING_PAYMENT" &&
    searched !== null &&
    !searched.available
  const searchOffline = priceSearch.data?.status === "offline"
  const mode: BrowserMode =
    view?.kind === "taken" || takenEarly
      ? { kind: "taken" }
      : view?.kind === "offline" ||
          (searchOffline && intent.status === "UNCHECKED")
        ? { kind: "offline" }
        : priceSearch.isFetching
          ? { kind: "loading" }
          : { kind: "available" }

  if (intent.status === "PAID")
    return (
      <Frame
        surface={surface}
        domain={domain}
        storeName={storeName}
        mode={{ kind: "connecting", stage: 1 }}
      >
        <h1 className="dx-title">{domain} is paid for</h1>
        <p className="dx-lede">
          We’re registering it and connecting it to your store.
        </p>
        <div className="dx-actions">
          <button
            type="button"
            className="dx-cta"
            onClick={() =>
              onPaid({ intentId: intent.id, orderId: intent.order?.id ?? null })
            }
          >
            See progress
          </button>
        </div>
      </Frame>
    )

  // A closed request (old link, or replaced by a close match) can't be paid.
  if (intent.status === "CANCELLED" && !view)
    return (
      <Frame
        surface={surface}
        domain={domain}
        storeName={storeName}
        mode={mode}
      >
        <ResultScreen
          view={{ kind: "cancelled", domain }}
          error={error}
          busy={busy}
          switching={switching}
          onExit={onExit}
          onSuggestion={(s) => void pickSuggestion(s)}
          onRetry={pay}
          onCancel={() => exitWith("cancel")}
          onSearchAgain={onSearchAgain}
        />
      </Frame>
    )

  if (
    view &&
    view.kind !== "redirect" &&
    view.kind !== "paid" &&
    view.kind !== "needs_registrant"
  )
    return (
      <Frame
        surface={surface}
        domain={domain}
        storeName={storeName}
        mode={mode}
      >
        <ResultScreen
          view={view}
          error={error}
          busy={busy}
          switching={switching}
          onExit={onExit}
          onSuggestion={(s) => void pickSuggestion(s)}
          onRetry={() => {
            setView(null)
            pay()
          }}
          onCancel={() => exitWith("cancel")}
          onSearchAgain={onSearchAgain}
        />
      </Frame>
    )

  if (takenEarly && priceSearch.data?.status === "ok")
    return (
      <Frame
        surface={surface}
        domain={domain}
        storeName={storeName}
        mode={mode}
      >
        <ResultScreen
          view={{
            kind: "taken",
            domain,
            suggestions: [
              ...priceSearch.data.results,
              ...priceSearch.data.suggestions,
            ].filter((r) => r.purchasable && r.domain !== domain),
          }}
          error={error}
          busy={busy}
          switching={switching}
          onExit={onExit}
          onSuggestion={(s) => void pickSuggestion(s)}
          onRetry={pay}
          onCancel={() => exitWith("cancel")}
          onSearchAgain={onSearchAgain}
        />
      </Frame>
    )

  const hasOwner = Boolean(profile.data)
  return (
    <CheckoutFrame step={step} hasOwner={hasOwner} surface={surface}>
      <div className={step === "review" ? "dx-panel dx-review" : "dx-panel"}>
        {error ? (
          <p className="dx-error" role="alert">
            {error}
          </p>
        ) : null}
        {step === "review" ? (
          <>
            <div className="dx-summary">
              <output
                className="dx-availability"
                data-ready={Boolean(
                  searched?.purchasable && !priceSearch.isFetching,
                )}
              >
                {priceSearch.isFetching ? (
                  <>
                    <span className="dx-spin" /> Checking availability
                  </>
                ) : intent.order ? (
                  "Payment pending"
                ) : searched?.purchasable ? (
                  <>
                    <DxIcon name="check" /> Available
                  </>
                ) : searchOffline ? (
                  "Can’t check now"
                ) : (
                  "Availability unconfirmed"
                )}
              </output>
              <h2 className="dx-summary-name">{domain}</h2>
              {storeName ? <p>For {storeName}</p> : null}
              <svg
                className="dx-orbit"
                aria-hidden="true"
                viewBox="0 0 144 120"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
              >
                <g transform="rotate(22 72 60)">
                  <circle
                    cx="72"
                    cy="60"
                    r="42"
                    fill="currentColor"
                    fillOpacity=".07"
                  />
                  <ellipse cx="72" cy="60" rx="21" ry="42" />
                  <path d="M72 18v84M30 60h84M37 37q35 14 70 0M37 83q35-14 70 0" />
                </g>
                <path
                  d="M31 58C-24 110 45 98 86 77S159 12 110 34"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
                <circle cx="119" cy="55" r="5" fill="currentColor" />
                <path
                  fill="#ff9b45"
                  stroke="none"
                  d="M23 13q0 12 12 12-12 0-12 12 0-12-12-12 12 0 12-12M116 87q0 9 9 9-9 0-9 9 0-9-9-9 9 0 9-9"
                />
              </svg>
            </div>
            <dl className="dx-rows">
              <div>
                <dt>Registration</dt>
                <dd>{DOMAIN_YEARS} year</dd>
              </div>
              <div>
                <dt>Renewal after {DOMAIN_YEARS} year</dt>
                <dd>
                  {renewal
                    ? formatMoney(renewal)
                    : priceSearch.isFetching
                      ? "Checking…"
                      : "Price unconfirmed"}
                </dd>
              </div>
              <div className="dx-total" aria-live="polite">
                <dt>
                  Total today <small>All fees included</small>
                </dt>
                <dd className={price ? "dx-amount" : undefined}>
                  {price
                    ? formatMoney(price)
                    : priceSearch.isFetching
                      ? "Checking…"
                      : "Checked before you pay"}
                </dd>
              </div>
            </dl>
            {searchOffline ? (
              <p className="dx-help">
                Domain search is offline. We’ll check the name before payment.
              </p>
            ) : null}
            {hasOwner ? (
              <div className="dx-owner-saved">
                <span>
                  Owner: <b>{profile.data?.displayName}</b>
                </span>
                <button
                  type="button"
                  className="dx-link"
                  onClick={() => setStep("owner")}
                >
                  Change
                </button>
              </div>
            ) : null}
            <label className="dx-consent">
              <input
                type="checkbox"
                checked={accepted}
                onChange={(event) => setAccepted(event.target.checked)}
              />
              <span>
                I’m authorised by the domain owner and accept the{" "}
                <a
                  href={
                    intent.tld === "com.ng"
                      ? "https://go54.com/domain-registrant-agreement"
                      : "https://www.openprovider.com/company/policies"
                  }
                  rel="noreferrer"
                  target="_blank"
                >
                  registrar’s registration and privacy policies
                </a>
                , including ICANN or NiRA dispute rules.
              </span>
            </label>
            <div className="dx-actions">
              <button
                type="button"
                className="dx-cta"
                disabled={
                  !accepted || busy || !versions.data || profile.isPending
                }
                onClick={() => (hasOwner ? pay() : setStep("owner"))}
              >
                {checkout.isPending
                  ? "Opening secure checkout…"
                  : hasOwner
                    ? `Pay ${price ? formatMoney(price) : ""} securely`.replace(
                        "  ",
                        " ",
                      )
                    : "Continue to owner details"}
              </button>
              <button
                type="button"
                className="dx-line"
                disabled={busy}
                onClick={() => exitWith("pay_later")}
              >
                Pay later
              </button>
            </div>
          </>
        ) : (
          <form className="dx-form" onSubmit={submitOwner}>
            <div className="dx-two">
              <Field
                label="First name"
                name="firstName"
                required
                autoComplete="given-name"
              />
              <Field
                label="Last name"
                name="lastName"
                required
                autoComplete="family-name"
              />
            </div>
            <Field
              label="Business name (optional)"
              name="companyName"
              autoComplete="organization"
            />
            <Field
              label="Email"
              name="email"
              type="email"
              required
              autoComplete="email"
            />
            <div className="dx-phone">
              <Field
                label="Code"
                name="phoneCountryCode"
                defaultValue="234"
                required
              />
              <Field
                label="Phone"
                name="phoneNumber"
                inputMode="tel"
                required
                autoComplete="tel-national"
              />
            </div>
            <Field
              label="Address"
              name="addressLine1"
              required
              autoComplete="address-line1"
            />
            <Field
              label="Address line 2 (optional)"
              name="addressLine2"
              autoComplete="address-line2"
            />
            <div className="dx-two">
              <Field
                label="City"
                name="city"
                required
                autoComplete="address-level2"
              />
              <Field
                label="State"
                name="region"
                required
                autoComplete="address-level1"
              />
            </div>
            <div className="dx-two">
              <Field
                label="Country"
                name="countryCode"
                defaultValue="NG"
                required
                maxLength={2}
              />
              <Field
                label="Postal code (optional)"
                name="postalCode"
                autoComplete="postal-code"
              />
            </div>
            <div className="dx-actions">
              <button
                type="submit"
                className="dx-cta"
                disabled={busy || !accepted || !versions.data}
              >
                {saveOwner.isPending
                  ? "Saving…"
                  : checkout.isPending
                    ? "Opening secure checkout…"
                    : "Save and pay"}
              </button>
              <button
                type="button"
                className="dx-line"
                disabled={busy}
                onClick={() => {
                  setError("")
                  setStep("review")
                }}
              >
                Back
              </button>
            </div>
            {!accepted ? (
              <p className="dx-help">
                Tick the agreement on the review step first.
              </p>
            ) : null}
          </form>
        )}
      </div>
    </CheckoutFrame>
  )
}

function CheckoutFrame({
  surface,
  step,
  hasOwner,
  children,
}: {
  surface: "page" | "sheet"
  step: Step
  hasOwner: boolean
  children: React.ReactNode
}) {
  const steps =
    hasOwner && step === "review"
      ? ["Review", "Pay"]
      : ["Review", "Owner details", "Pay"]
  const at = step === "owner" ? 1 : 0
  return (
    <div className={`dx dx-checkout${surface === "sheet" ? " dx-sheet" : ""}`}>
      <section className="dx-page">
        <ol className="dx-steps" aria-label="Payment steps">
          {steps.map((label, index) => (
            <li
              key={label}
              className={index < at ? "is-done" : index === at ? "is-now" : ""}
              aria-current={index === at ? "step" : undefined}
            >
              <span aria-hidden="true">
                {index < at ? <DxIcon name="check" /> : index + 1}
              </span>
              {label}
            </li>
          ))}
        </ol>
        <h1 className="dx-title">
          {step === "owner" ? "Who owns this domain?" : "Review your domain"}
        </h1>
        <p className="dx-lede">
          {step === "owner"
            ? "The registry needs a real person or registered business. We only use this for the domain."
            : "After payment, we’ll register your domain, connect it to your store and enable HTTPS."}
        </p>
        {children}
      </section>
    </div>
  )
}

function Field({
  label,
  ...input
}: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="dx-field">
      {label}
      <input {...input} />
    </label>
  )
}

export function ResultScreen({
  view,
  error,
  busy,
  switching,
  onExit,
  onSuggestion,
  onRetry,
  onCancel,
  onSearchAgain,
}: {
  view: Exclude<
    CheckoutView,
    { kind: "redirect" } | { kind: "paid" } | { kind: "needs_registrant" }
  >
  error: string
  busy: boolean
  switching: boolean
  onExit: (reason: DomainPaymentExit) => void
  onSuggestion: (suggestion: DomainResultView) => void
  onRetry: () => void
  onCancel: () => void
  onSearchAgain?: (domain: string) => void
}) {
  const alert = error ? (
    <p className="dx-error" role="alert">
      {error}
    </p>
  ) : null
  const toDashboard = (
    <button
      type="button"
      className="dx-line"
      onClick={() => onExit("dashboard")}
    >
      Continue to dashboard
    </button>
  )
  if (view.kind === "offline")
    return (
      <>
        <h1 className="dx-title">We’ll check it and send you a link</h1>
        {alert}
        <div className="dx-off">
          <p>
            <b>Domain search is offline right now.</b> We saved {view.domain}{" "}
            and will check it soon. Nothing was charged. When it’s confirmed
            we’ll email you a link to pay.
          </p>
          <div className="dx-actions">
            <button
              type="button"
              className="dx-cta"
              onClick={() => onExit("dashboard")}
            >
              Continue to dashboard
            </button>
            <button
              type="button"
              className="dx-line"
              disabled={busy}
              onClick={onRetry}
            >
              Try again
            </button>
          </div>
        </div>
      </>
    )
  if (view.kind === "taken")
    return (
      <>
        <h1 className="dx-title">{view.domain} was just taken</h1>
        <p className="dx-lede">
          Someone registered it first. Nothing was charged. Pick a close match:
        </p>
        {alert}
        {view.suggestions.length ? (
          <div className="dx-sugg" aria-label="Close matches">
            {view.suggestions.slice(0, 4).map((s) => (
              <button
                type="button"
                key={s.domain}
                disabled={switching}
                onClick={() => onSuggestion(s)}
              >
                {s.domain} <em>{formatMoney(s.price)}</em>
              </button>
            ))}
          </div>
        ) : (
          <p className="dx-help">We couldn’t find a close match right now.</p>
        )}
        {switching ? (
          <p className="dx-status" style={{ marginTop: 14 }}>
            <span className="dx-spin" aria-hidden="true" /> Saving your new
            choice…
          </p>
        ) : null}
        <div className="dx-actions" style={{ marginTop: 18 }}>
          {onSearchAgain ? (
            <button
              type="button"
              className="dx-line"
              onClick={() => onSearchAgain(view.domain.split(".")[0] ?? "")}
            >
              Search another name
            </button>
          ) : null}
          {toDashboard}
        </div>
      </>
    )
  if (view.kind === "unavailable")
    return (
      <>
        <h1 className="dx-title">{view.domain} can’t be bought here</h1>
        <p className="dx-lede">
          {view.reason === "premium"
            ? "It’s a premium name with a special price, and we don’t sell premium names yet. Nothing was charged."
            : "We couldn’t get a price for it right now. Nothing was charged."}
        </p>
        {alert}
        <div className="dx-actions">
          {view.reason === "unpriced" ? (
            <button
              type="button"
              className="dx-cta"
              disabled={busy}
              onClick={onRetry}
            >
              Try again
            </button>
          ) : null}
          {onSearchAgain ? (
            <button
              type="button"
              className="dx-line"
              onClick={() => onSearchAgain(view.domain.split(".")[0] ?? "")}
            >
              Search another name
            </button>
          ) : null}
          <button
            type="button"
            className="dx-line"
            disabled={busy}
            onClick={onCancel}
          >
            Remove this domain
          </button>
          {toDashboard}
        </div>
      </>
    )
  return (
    <>
      <h1 className="dx-title">This domain request was closed</h1>
      <p className="dx-lede">
        {view.domain} was cancelled, so it can’t be paid for. You can search for
        it again from Settings → Domains.
      </p>
      {alert}
      <div className="dx-actions">
        {onSearchAgain ? (
          <button
            type="button"
            className="dx-cta"
            onClick={() => onSearchAgain(view.domain.split(".")[0] ?? "")}
          >
            Search again
          </button>
        ) : null}
        {toDashboard}
      </div>
    </>
  )
}

function Frame({
  surface,
  domain,
  storeName,
  mode,
  children,
}: {
  surface: "page" | "sheet"
  domain: string
  storeName?: string | null
  mode: BrowserMode
  children: React.ReactNode
}) {
  return (
    <div className={`dx${surface === "sheet" ? " dx-sheet" : ""}`}>
      <div className="dx-page">
        <section className="dx-left">{children}</section>
        {surface === "page" ? (
          <aside
            className="dx-right"
            aria-label="Your store at its new address"
          >
            <DomainBrowser domain={domain} storeName={storeName} mode={mode} />
          </aside>
        ) : null}
      </div>
    </div>
  )
}

export type { DomainIntent }
