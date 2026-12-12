"use client"

import { Footer } from "@/components/marketing/footer"
import { Front } from "@/components/marketing/front"
import { Header } from "@/components/marketing/header"
import { Icon } from "@/components/marketing/icon"
import { marketingAttrs } from "@/lib/marketing-interactions"
import { TRPCReactProvider } from "@/trpc/client"
import { DomainResults, DomainSetup } from "./domain-results"
import {
  DOMAIN_TLDS,
  type DomainTld,
  browserPreview,
  businessName,
  storeTitle,
  typedLabel,
} from "./domain-search-state"
import { HeroPreview, StorePreview } from "./store-preview"
import { useDomainSearch } from "./use-domain-search"
import "./domain-landing.css"

export type DomainLandingProps = {
  signupEnabled: boolean
  domainSearchEnabled: boolean
  startHref: string
  loginHref: string
}

export function DomainLanding(props: DomainLandingProps) {
  return (
    <TRPCReactProvider>
      <Landing {...props} dedicated={false} />
    </TRPCReactProvider>
  )
}

export function DedicatedDomains(props: DomainLandingProps) {
  return (
    <TRPCReactProvider>
      <Landing {...props} dedicated />
    </TRPCReactProvider>
  )
}

function Landing({
  dedicated,
  ...props
}: DomainLandingProps & { dedicated: boolean }) {
  const search = useDomainSearch(props)
  const { state, dispatch, runSearch } = search
  const { signupEnabled, startHref, loginHref } = props
  const enabled = props.domainSearchEnabled && !state.disabled
  const navigation = { domainSearchEnabled: enabled, startHref, loginHref }
  const preview = browserPreview(state)
  const label = preview.label
  const brand =
    enabled && preview.url && label && state.phase.kind !== "invalid"
      ? {
          url: preview.url,
          name: storeTitle(
            label === typedLabel(state.query)
              ? businessName(state.query) || label
              : label,
          ),
        }
      : null
  const aside = (
    <HeroPreview
      brand={brand}
      busy={!!state.choice?.starting}
      onClear={() => {
        dispatch({ type: "typed", query: "" })
        requestAnimationFrame(() =>
          document.getElementById("domainName")?.focus(),
        )
      }}
    />
  )
  const controls = (
    <>
      {enabled && (
        <section id="domains" aria-label="Domain search">
          {state.choice ? (
            <DomainSetup
              search={search}
              choice={state.choice}
              signupEnabled={signupEnabled}
            />
          ) : (
            <>
              <form
                id="domainForm"
                aria-label="Domain search"
                onSubmit={(event) => {
                  event.preventDefault()
                  // Enter can submit without blurring the field. Keep the
                  // suffix in the selector only, as for a pointer submission.
                  dispatch({ type: "split_ending" })
                  if (window.matchMedia("(pointer: coarse)").matches)
                    event.currentTarget.querySelector("input")?.blur()
                  void runSearch(true)
                }}
              >
                <label htmlFor="domainName">Find your store’s domain</label>
                <div className="searchBox">
                  <div className="field">
                    <input
                      autoComplete="off"
                      aria-label="Business name"
                      id="domainName"
                      aria-describedby="domainHint"
                      aria-invalid={state.phase.kind === "invalid"}
                      placeholder="Your business name"
                      maxLength={120}
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      enterKeyHint="search"
                      required
                      value={state.query}
                      onChange={(event) =>
                        dispatch({ type: "typed", query: event.target.value })
                      }
                      onBlur={() => dispatch({ type: "split_ending" })}
                    />
                    <div className="suffix">
                      <select
                        id="ending"
                        aria-label="Domain extension"
                        value={state.tld}
                        onChange={(event) =>
                          dispatch({
                            type: "tld_selected",
                            tld: event.target.value as DomainTld,
                          })
                        }
                      >
                        {DOMAIN_TLDS.map((tld) => (
                          <option key={tld} value={tld}>
                            .{tld}
                          </option>
                        ))}
                      </select>
                      <Icon name="caret-down" size={21} />
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="cta"
                    disabled={state.phase.kind === "checking"}
                    {...marketingAttrs("search", "domains", "domains")}
                  >
                    Search <Icon name="magnifying-glass" size={21} />
                  </button>
                </div>
              </form>
              <div
                id="result"
                aria-live="polite"
                aria-atomic="true"
                data-state={
                  state.phase.kind === "result"
                    ? state.phase.response.results.some(
                        (item) => item.purchasable,
                      )
                      ? "available"
                      : "locked"
                    : state.phase.kind === "rate_limited"
                      ? "error"
                      : state.phase.kind
                }
              >
                <DomainResults {...search} />
              </div>
            </>
          )}
          <div className="byline" id="domainHint">
            Your store includes a free address. Pay for a domain after setup.
          </div>
        </section>
      )}
      <div className="pitchLinks">
        <a
          href={startHref}
          {...marketingAttrs(signupEnabled ? "signup" : "contact", "hero")}
        >
          {signupEnabled ? "Start free" : "Talk to us"}{" "}
          <Icon name="arrow-right" size={21} />
        </a>
        <a href={dedicated ? "/#tour" : "#tour"} className="alt">
          Follow a sale <Icon name="arrow-right" size={21} />
        </a>
      </div>
    </>
  )
  const store = <StorePreview brand={brand} enabled={enabled} />
  if (!dedicated)
    return (
      <>
        <Front {...navigation} aside={aside}>
          {controls}
        </Front>
        {store}
      </>
    )
  return (
    <>
      <div className="front" id="top">
        <div id="lagoon" aria-hidden="true" />
        <Header {...navigation} />
        <main className="wrap" id="main">
          <div className="pitch">
            <h1>
              {enabled ? (
                <>
                  Secure your
                  <br />
                  <em>business domain.</em>
                </>
              ) : (
                <>
                  Business domains
                  <br />
                  <em>coming soon.</em>
                </>
              )}
            </h1>
            <p>
              {enabled
                ? "Check .com.ng and .com, compare prices and preview your store at its new address."
                : "Your store includes a free EwaTrade address. You can add a .com.ng or .com name when domains open."}
            </p>
            {controls}
          </div>
          {aside}
        </main>
      </div>
      {store}
      <Footer {...navigation} />
    </>
  )
}
