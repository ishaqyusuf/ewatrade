import { Icon } from "@/components/marketing/icon"
import { marketingAttrs } from "@/lib/marketing-interactions"
import { useEffect, useRef, useState } from "react"
import {
  type DomainChoice,
  type DomainResultView,
  type IntentSource,
  checkingStages,
  findResult,
  formatMoney,
} from "./domain-search-state"
import type { useDomainSearch } from "./use-domain-search"

type Search = ReturnType<typeof useDomainSearch>

function Notice({ icon, text }: { icon: string; text: string }) {
  return (
    <div className="resultTitle">
      <Icon name={icon} size={19} />
      <span>{text}</span>
    </div>
  )
}

function priceLabel(item: DomainResultView) {
  if (!item.available) return "Taken"
  if (item.isPremium) return "Premium"
  if (!item.purchasable || !item.price) return "Price unavailable"
  return `${formatMoney(item.price)} / year`
}

export function DomainResults({ state, dispatch, runSearch }: Search) {
  const { phase } = state
  const retry = (
    <button
      type="button"
      data-step="again"
      {...marketingAttrs("search", "domains", "domains")}
      onClick={() => void runSearch(true)}
    >
      Try again
    </button>
  )
  switch (phase.kind) {
    case "idle":
      return null
    case "checking":
      return checkingStages(phase.label)[phase.stage]
    case "invalid":
      return phase.message
    case "error":
    case "rate_limited":
      return (
        <>
          <Notice
            icon="warning-circle"
            text={
              phase.kind === "rate_limited"
                ? "Too many searches. Wait a minute, then try again."
                : "We couldn’t check this address. Try again or edit the name."
            }
          />
          <div className="decision">
            {retry}
            <button
              type="button"
              data-step="edit"
              onClick={() => document.getElementById("domainName")?.focus()}
            >
              Edit name
            </button>
          </div>
        </>
      )
    case "offline":
      return (
        <>
          <Notice icon="cloud-slash" text="Search is offline" />
          <p>
            We can’t confirm {phase.domain} yet. Continue with this name and
            check it before payment.
          </p>
          <div className="decision">
            {retry}
            <button
              type="button"
              className="cta"
              data-step="start"
              {...marketingAttrs("next_step", "domains", "offline_continue")}
              onClick={() => dispatch({ type: "continue_offline" })}
            >
              Continue unchecked
            </button>
          </div>
        </>
      )
    case "result": {
      const { results, suggestions } = phase.response
      const picked = state.pick ? findResult(state, state.pick) : null
      const available = results.find((item) => item.purchasable)
      const unavailable = results.find((item) => !item.purchasable)
      const renewal = formatMoney(picked?.renewal ?? null)
      return (
        <>
          {available ? (
            <Notice
              icon="check-circle-fill"
              text={
                results.length === 1
                  ? `.${available.tld} is available`
                  : unavailable
                    ? `.${unavailable.tld} ${unavailable.available ? "unavailable" : "taken"} · .${available.tld} available`
                    : "Available · Choose an ending"
              }
            />
          ) : (
            <Notice
              icon="info"
              text={
                results.some((item) => item.isPremium)
                  ? "Premium names can’t be purchased here."
                  : "Neither ending is available to buy."
              }
            />
          )}
          {results.map((item) => (
            <button
              key={item.domain}
              type="button"
              className="match"
              data-suffix={`.${item.tld}`}
              disabled={!item.purchasable}
              aria-pressed={state.pick === item.domain}
              onClick={() => dispatch({ type: "picked", domain: item.domain })}
            >
              <Icon
                name={
                  !item.purchasable
                    ? "minus-circle"
                    : state.pick === item.domain
                      ? "check-circle-fill"
                      : "circle"
                }
                size={22}
              />
              <b>{item.domain}</b>
              <span>{priceLabel(item)}</span>
            </button>
          ))}
          {suggestions
            .filter((item) => item.purchasable)
            .map((item) => (
              <button
                key={item.domain}
                type="button"
                data-suggest=""
                aria-pressed={state.pick === item.domain}
                onClick={() =>
                  dispatch({ type: "suggestion_picked", domain: item.domain })
                }
              >
                {state.pick === item.domain ? "Selected" : "Try"} {item.domain}{" "}
                · {formatMoney(item.price)}{" "}
                <Icon name="arrow-right" size={16} />
              </button>
            ))}
          {picked && (
            <div className="decision">
              <span>
                First year {formatMoney(picked.price)}
                <br />
                {renewal
                  ? `Renews at ${renewal} / year`
                  : "Renewal price unavailable"}
              </span>
              <button
                type="button"
                className="cta"
                data-step="start"
                {...marketingAttrs("next_step", "domains", "domains")}
                onClick={() => dispatch({ type: "get_started" })}
              >
                Get started <Icon name="arrow-right" size={18} />
              </button>
            </div>
          )}
        </>
      )
    }
  }
}

export function DomainSetup({
  choice,
  search,
  signupEnabled,
}: { choice: DomainChoice; search: Search; signupEnabled: boolean }) {
  const [source, setSource] = useState<IntentSource | null>(null)
  const first = useRef<HTMLButtonElement>(null)
  const isNew = source === "new_business"
  const price = formatMoney(
    findResult(search.state, choice.domain)?.price ?? null,
  )
  const busy = !!choice.starting
  useEffect(() => {
    first.current?.focus({ preventScroll: true })
  }, [])
  return (
    <div id="startDomain" ref={search.panelRef}>
      <button
        type="button"
        disabled={busy}
        ref={first}
        data-step="back"
        onClick={() => {
          search.dispatch({ type: "choice_closed" })
          requestAnimationFrame(() =>
            document.getElementById("domainName")?.focus(),
          )
        }}
      >
        <Icon name="arrow-left" size={18} /> Change domain
      </button>
      <h3>{choice.domain}</h3>
      <div className="summaryPrice">
        {choice.checked
          ? `${price} for the first year · Paid separately`
          : "Availability and price still need checking"}
      </div>
      {!source ? (
        <>
          <p>
            {signupEnabled
              ? "Which business will use this domain?"
              : "New business signup is currently closed."}
          </p>
          {signupEnabled && (
            <button
              type="button"
              className="route"
              data-step="new"
              onClick={() => setSource("new_business")}
            >
              Start a new business <Icon name="arrow-right" size={21} />
            </button>
          )}
          <button
            type="button"
            className="route"
            data-step="existing"
            onClick={() => setSource("existing_business")}
          >
            Use my existing business <Icon name="arrow-right" size={21} />
          </button>
        </>
      ) : (
        <>
          <p>
            {isNew
              ? "Create your store to continue setup."
              : "Sign in to open Settings → Domains."}{" "}
            Your chosen address will follow you. We’ll check it again before
            payment.
          </p>
          <button
            type="button"
            className="cta"
            data-step={isNew ? "signup" : "login"}
            disabled={busy}
            aria-busy={busy}
            {...marketingAttrs(isNew ? "signup" : "login", "domains", source)}
            onClick={() => void search.start(source)}
          >
            {busy ? "Saving…" : isNew ? "Create your store" : "Sign in"}{" "}
            <Icon name="arrow-right" size={21} />
          </button>
          <button
            type="button"
            disabled={busy}
            data-step="start"
            onClick={() => setSource(null)}
          >
            Switch business
          </button>
          {choice.error && <p role="alert">{choice.error}</p>}
        </>
      )}
    </div>
  )
}
