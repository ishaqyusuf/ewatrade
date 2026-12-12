"use client"

import { getDashboardLoginUrl } from "@/lib/auth-navigation"
import { marketingAttrs } from "@/lib/marketing-interactions"
import { TRPCReactProvider } from "@/trpc/client"
import { getDashboardSignupUrl } from "@ewatrade/onboarding/lib/signup-navigation"
import { type ReactNode, useId } from "react"

import { DomainBrowserPreview } from "./domain-browser-preview"
import { DomainIcon } from "./domain-icons"
import {
  DOMAIN_TLDS,
  type DomainResultView,
  type DomainSearchOk,
  type DomainSearchState,
  type IntentSource,
  browserPreview,
  checkingStages,
  formatMoney,
} from "./domain-search-state"
import "./domain-search.css"

import { useDomainSearch } from "./use-domain-search"

type DomainSearchSectionProps = {
  /** Build-time launch gate (`isWebsiteDomainsLaunchApproved`). */
  enabled: boolean
  /** `h1` on the dedicated page, `h2` inside the home page. */
  headingLevel?: "h1" | "h2"
  /** Rendered instead of the section when domains are not launched. */
  fallback?: ReactNode
}

export function DomainSearchSection(props: DomainSearchSectionProps) {
  if (!props.enabled) return <>{props.fallback ?? null}</>
  return (
    <TRPCReactProvider>
      <DomainSearch {...props} />
    </TRPCReactProvider>
  )
}

function DomainSearch({
  headingLevel = "h2",
  fallback,
}: DomainSearchSectionProps) {
  const { state, dispatch, runSearch, start, panelRef } = useDomainSearch({
    signupEnabled: true,
    loginHref: getDashboardLoginUrl(),
    startHref: getDashboardSignupUrl(),
  })
  const inputId = useId()
  const Heading = headingLevel

  if (state.disabled) return <>{fallback ?? null}</>

  const preview = browserPreview(state)

  return (
    <section className="dms" id="domains" aria-labelledby={`${inputId}-h`}>
      <div className="dms-inner">
        <div className="dms-left">
          <p className="dms-eyebrow">Domains</p>
          <Heading className="dms-h" id={`${inputId}-h`}>
            Secure your business domain.
          </Heading>
          <p className="dms-lede">
            Type your business name and see your store at its own address. We
            register the name, connect it to your store and turn on the padlock.
            You pay for it at the end of setup.
          </p>
          <div
            className={`dms-panel${state.choice ? " is-choice" : ""}`}
            ref={panelRef}
          >
            {state.choice ? (
              <Choice
                domain={state.choice.domain}
                checked={state.choice.checked}
                starting={state.choice.starting}
                error={state.choice.error}
                onBack={() => dispatch({ type: "choice_closed" })}
                onStart={(source) => void start(source)}
              />
            ) : (
              <>
                <form
                  className="dms-search"
                  aria-label="Domain search"
                  autoComplete="off"
                  onSubmit={(event) => {
                    event.preventDefault()
                    void runSearch(true)
                  }}
                >
                  <label className="dms-field" htmlFor={inputId}>
                    <span className="ew-sr">Business name</span>
                    <input
                      id={inputId}
                      name="q"
                      value={state.query}
                      maxLength={120}
                      placeholder="Type your business name"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      enterKeyHint="search"
                      onChange={(event) =>
                        dispatch({ query: event.target.value, type: "typed" })
                      }
                    />
                  </label>
                  <fieldset className="dms-tlds">
                    <legend className="ew-sr">Domain ending</legend>
                    {DOMAIN_TLDS.map((tld) => (
                      <label key={tld}>
                        <input
                          className="ew-sr"
                          type="radio"
                          name={`${inputId}-tld`}
                          value={tld}
                          checked={state.tld === tld}
                          onChange={() =>
                            dispatch({ tld, type: "tld_selected" })
                          }
                        />
                        .{tld}
                      </label>
                    ))}
                  </fieldset>
                  <button
                    type="submit"
                    className="dms-go"
                    {...marketingAttrs("search", "domains", "domains")}
                  >
                    <DomainIcon name="search" />
                    <span>Check</span>
                  </button>
                </form>
                <div className="dms-out" aria-live="polite">
                  <Outcome
                    state={state}
                    onPick={(domain) => dispatch({ domain, type: "picked" })}
                    onSuggestion={(domain) =>
                      dispatch({ domain, type: "suggestion_picked" })
                    }
                    onGetStarted={() => dispatch({ type: "get_started" })}
                    onContinue={() => dispatch({ type: "continue_offline" })}
                    onRetry={() => void runSearch(true)}
                  />
                </div>
              </>
            )}
          </div>
        </div>
        <div className="dms-right">
          <DomainBrowserPreview preview={preview} tld={state.tld} />
        </div>
      </div>
    </section>
  )
}

function Outcome({
  state,
  onPick,
  onSuggestion,
  onGetStarted,
  onContinue,
  onRetry,
}: {
  state: DomainSearchState
  onPick: (domain: string) => void
  onSuggestion: (domain: string) => void
  onGetStarted: () => void
  onContinue: () => void
  onRetry: () => void
}) {
  const { phase } = state
  switch (phase.kind) {
    case "idle":
      return (
        <p className="dms-note">
          We check .com.ng and .com together and show the yearly price for each.
        </p>
      )
    case "checking": {
      const stages = checkingStages(phase.label)
      return (
        <p className="dms-status">
          <span className="dms-spin" /> {stages[phase.stage]}…
        </p>
      )
    }
    case "invalid":
      return (
        <p className="dms-bad">
          <DomainIcon name="x" /> {phase.message}
        </p>
      )
    case "rate_limited":
      return (
        <div className="dms-off">
          <p>
            <b>Too many searches from your network.</b> Wait a minute, then try
            again.
          </p>
          <div className="dms-off-acts">
            <button type="button" className="dms-line" onClick={onRetry}>
              <DomainIcon name="refresh" /> Try again
            </button>
          </div>
        </div>
      )
    case "error":
      return (
        <div className="dms-off">
          <p>
            <b>We couldn’t reach EwaTrade.</b> Check your connection and try
            again.
          </p>
          <div className="dms-off-acts">
            <button type="button" className="dms-line" onClick={onRetry}>
              <DomainIcon name="refresh" /> Try again
            </button>
          </div>
        </div>
      )
    case "offline":
      return (
        <div className="dms-off">
          <p>
            <b>Domain search is offline right now.</b> Continue with{" "}
            {phase.domain} and we check it before you pay anything.
          </p>
          <div className="dms-off-acts">
            <button
              type="button"
              className="dms-cta"
              onClick={onContinue}
              {...marketingAttrs("next_step", "domains", "offline_continue")}
            >
              Continue with {phase.domain} <DomainIcon name="arrow" />
            </button>
            <button
              type="button"
              className="dms-line"
              onClick={onRetry}
              {...marketingAttrs("search", "domains", "domains")}
            >
              <DomainIcon name="refresh" /> Try again
            </button>
          </div>
        </div>
      )
    case "result":
      return (
        <Results
          response={phase.response}
          pick={state.pick}
          onPick={onPick}
          onSuggestion={onSuggestion}
          onGetStarted={onGetStarted}
        />
      )
  }
}

function Results({
  response,
  pick,
  onPick,
  onSuggestion,
  onGetStarted,
}: {
  response: DomainSearchOk
  pick: string | null
  onPick: (domain: string) => void
  onSuggestion: (domain: string) => void
  onGetStarted: () => void
}) {
  const cards = [...response.results].sort((a, b) =>
    a.tld === b.tld ? 0 : a.tld === "com.ng" ? -1 : 1,
  )
  const picked =
    [...response.results, ...response.suggestions].find(
      (item) => item.domain === pick,
    ) ?? null
  const group = useId()
  const fromSuggestion =
    picked && !response.results.some((item) => item.domain === picked.domain)
  return (
    <>
      <fieldset className="dms-cards">
        <legend className="ew-sr">Endings for {response.name}</legend>
        {cards.map((item) => (
          <ResultCard
            key={item.domain}
            item={item}
            group={group}
            picked={pick === item.domain}
            onPick={onPick}
          />
        ))}
      </fieldset>
      {response.suggestions.length ? (
        <div className="dms-sugg">
          <span>Close matches</span>
          {response.suggestions.map((item) => (
            <button
              type="button"
              key={item.domain}
              aria-pressed={pick === item.domain}
              onClick={() => onSuggestion(item.domain)}
            >
              {item.domain} <em>{formatMoney(item.price)}</em>
            </button>
          ))}
        </div>
      ) : null}
      {picked?.purchasable ? (
        <div className="dms-total" key={picked.domain}>
          <div className="dms-total-text">
            <span>
              <b>{picked.domain}</b>
              {fromSuggestion ? " (close match)" : ""} ·{" "}
              {formatMoney(picked.price)} a year
            </span>
            <small>Pay for your domain after you set up your store.</small>
          </div>
          <button
            type="button"
            className="dms-cta"
            onClick={onGetStarted}
            {...marketingAttrs("next_step", "domains", "domains")}
          >
            Get started <DomainIcon name="arrow" />
          </button>
        </div>
      ) : null}
    </>
  )
}

function ResultCard({
  item,
  picked,
  group,
  onPick,
}: {
  item: DomainResultView
  picked: boolean
  group: string
  onPick: (domain: string) => void
}) {
  if (!item.available) {
    return (
      <div className="dms-card is-taken">
        <div className="dms-card-tld">.{item.tld}</div>
        <div className="dms-card-name">{item.domain}</div>
        <div className="dms-card-st">
          <DomainIcon name="x" /> Taken
        </div>
      </div>
    )
  }
  if (!item.purchasable) {
    return (
      <div className="dms-card is-premium">
        <div className="dms-card-tld">.{item.tld}</div>
        <div className="dms-card-name">{item.domain}</div>
        {item.price ? (
          <div className="dms-card-price">
            <b>{formatMoney(item.price)}</b>
            <span>a year</span>
          </div>
        ) : null}
        <div className="dms-card-st">
          <DomainIcon name="sparkle" />{" "}
          {item.isPremium ? "Premium, not for sale yet" : "Price not ready yet"}
        </div>
      </div>
    )
  }
  const renewal = formatMoney(item.renewal)
  return (
    <label className={`dms-card is-open${picked ? " is-picked" : ""}`}>
      <input
        className="ew-sr"
        type="radio"
        name={group}
        value={item.domain}
        checked={picked}
        onChange={() => onPick(item.domain)}
      />
      <div className="dms-card-tld">.{item.tld}</div>
      <div className="dms-card-name">{item.domain}</div>
      <div className="dms-card-price">
        <b>{formatMoney(item.price)}</b>
        <span>first year</span>
      </div>
      {renewal ? (
        <div className="dms-card-renew">Renews at {renewal} a year</div>
      ) : null}
      <div className="dms-card-st">
        <DomainIcon name="check" /> Available
      </div>
      <span className="dms-radio" aria-hidden="true" />
    </label>
  )
}

function Choice({
  domain,
  checked,
  starting,
  error,
  onBack,
  onStart,
}: {
  domain: string
  checked: boolean
  starting: IntentSource | null
  error: string | null
  onBack: () => void
  onStart: (source: IntentSource) => void
}) {
  const options: Array<{
    source: IntentSource
    icon: "store" | "building"
    title: string
    body: string
  }> = [
    {
      body: "Create your account and store first. Paying for the name is the last step.",
      icon: "store",
      source: "new_business",
      title: "Start a new business with it",
    },
    {
      body: "Sign in and add it to the store you already run on EwaTrade.",
      icon: "building",
      source: "existing_business",
      title: "Use it for my business",
    },
  ]
  return (
    <div className="dms-choice">
      <button
        type="button"
        className="dms-change"
        onClick={onBack}
        disabled={Boolean(starting)}
      >
        <DomainIcon name="back" /> Change domain
      </button>
      <p className="dms-choice-domain">
        <b>{domain}</b>
        <span
          className={checked ? "dms-tag dms-tag--ok" : "dms-tag dms-tag--wait"}
        >
          {checked ? "Available" : "Not checked yet"}
        </span>
      </p>
      <h3 className="dms-choice-title">What is this domain for?</h3>
      <div className="dms-options">
        {options.map((option) => (
          <button
            type="button"
            key={option.source}
            className="dms-option"
            disabled={Boolean(starting)}
            aria-busy={starting === option.source}
            onClick={() => onStart(option.source)}
            {...marketingAttrs(
              option.source === "new_business" ? "signup" : "login",
              "domains",
              option.source,
            )}
          >
            <span className="dms-option-icon">
              <DomainIcon name={option.icon} />
            </span>
            <span className="dms-option-text">
              <strong>{option.title}</strong>
              <span>{option.body}</span>
            </span>
            {starting === option.source ? (
              <span className="dms-spin" />
            ) : (
              <DomainIcon name="arrow" className="dms-option-go" />
            )}
          </button>
        ))}
      </div>
      <p className="dms-pay-note">
        <DomainIcon name="lock" /> Pay for your domain after you set up your
        store.{" "}
        {checked
          ? "Nothing is charged now."
          : "We check the name before you pay anything."}
      </p>
      {error ? (
        <p className="dms-bad" role="alert">
          <DomainIcon name="x" /> {error}
        </p>
      ) : null}
    </div>
  )
}
