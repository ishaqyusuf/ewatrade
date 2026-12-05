"use client"

import { useTRPC } from "@/trpc/client"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type FormEvent, forwardRef, useState } from "react"
import { type BrowserMode, DomainBrowser, DxIcon } from "./domain-browser"
import { type DomainResultView, formatMoney } from "./model"
import "./domain-intent.css"

type Tld = "com.ng" | "com"

/**
 * Settings → Domains "Get a new domain" (Workshop direction 03 dashboard):
 * search, `.com.ng` / `.com` comparison cards, the store in a browser at the
 * picked address. Buying saves a domain intent for this business and opens
 * the shared payment flow; when search is offline the name can be saved and
 * checked later.
 */
export const DomainSearchPanel = forwardRef<
  HTMLInputElement,
  {
    storeName: string
    initialQuery?: string
    onPay: (intentId: string) => void
  }
>(function DomainSearchPanel({ storeName, initialQuery = "", onPay }, ref) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const [text, setText] = useState(initialQuery)
  const [tld, setTld] = useState<Tld>(
    initialQuery.endsWith(".com") ? "com" : "com.ng",
  )
  const [submitted, setSubmitted] = useState<{
    query: string
    tld: Tld
  } | null>(
    initialQuery
      ? {
          query: initialQuery,
          tld: initialQuery.endsWith(".com") ? "com" : "com.ng",
        }
      : null,
  )
  const [pick, setPick] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [error, setError] = useState("")
  const search = useQuery({
    ...trpc.domainSearch.search.queryOptions(
      submitted ?? { query: "", tld: "com.ng" },
    ),
    enabled: Boolean(submitted?.query.trim()),
    retry: false,
    staleTime: 60_000,
  })
  const create = useMutation(trpc.domainIntent.create.mutationOptions())
  const claim = useMutation(
    trpc.domainIntent.claimForCurrentBusiness.mutationOptions(),
  )
  const saving = create.isPending || claim.isPending

  function run(event?: FormEvent) {
    event?.preventDefault()
    const query = text.trim()
    setError("")
    setSaved(null)
    setPick(null)
    if (!query) return setSubmitted(null)
    if (submitted?.query === query && submitted.tld === tld)
      void search.refetch()
    else setSubmitted({ query, tld })
  }

  async function saveIntent(domain: string, checked: boolean) {
    setError("")
    try {
      const created = await create.mutateAsync({
        checked,
        domain,
        source: "existing_business",
      })
      if (created.status !== "ok")
        throw new Error(
          created.status === "invalid"
            ? created.message
            : "Domains aren’t available right now.",
        )
      const intent = await claim.mutateAsync({ token: created.token })
      await queryClient.invalidateQueries(trpc.domainIntent.pathFilter())
      return intent
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "That name couldn’t be saved. Try again.",
      )
      return null
    }
  }

  const data = search.data
  const results =
    data?.status === "ok"
      ? [...data.results].sort(
          (a, b) => Number(b.tld === "com.ng") - Number(a.tld === "com.ng"),
        )
      : []
  const picked =
    results.find((r) => r.domain === pick && r.purchasable) ??
    results.find((r) => r.tld === submitted?.tld && r.purchasable) ??
    results.find((r) => r.purchasable) ??
    null
  const typed = text.trim().toLowerCase().replace(/\s+/g, "")
  const typedDomain = typed
    ? typed.includes(".")
      ? typed
      : `${typed}.${tld}`
    : ""
  const browserDomain =
    data?.status === "ok"
      ? (picked?.domain ?? results[0]?.domain ?? "")
      : data?.status === "offline"
        ? data.domain
        : typedDomain
  const mode: BrowserMode = search.isFetching
    ? { kind: "loading" }
    : data?.status === "offline"
      ? { kind: "offline" }
      : data?.status === "ok"
        ? picked
          ? { kind: "available" }
          : { kind: "taken" }
        : { kind: "idle" }

  return (
    <section className="dx dx-buy" aria-labelledby="dx-buy-title">
      <div className="dx-left">
        <h2 id="dx-buy-title">Get a new domain</h2>
        <form className="dx-search" onSubmit={run}>
          <input
            ref={ref}
            type="search"
            aria-label="Domain name"
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
            placeholder="Type your business name"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <fieldset className="dx-tlds">
            <legend className="sr-only">Ending</legend>
            {(["com.ng", "com"] as const).map((value) => (
              <label key={value} data-checked={tld === value}>
                <input
                  type="radio"
                  name="dx-tld"
                  value={value}
                  checked={tld === value}
                  onChange={() => {
                    setTld(value)
                    const match = results.find(
                      (r) => r.tld === value && r.purchasable,
                    )
                    if (match) setPick(match.domain)
                    else if (text.trim())
                      setSubmitted({ query: text.trim(), tld: value })
                  }}
                />
                .{value}
              </label>
            ))}
          </fieldset>
          <button type="submit" className="dx-go" disabled={search.isFetching}>
            {search.isFetching ? "Checking…" : "Check"}
          </button>
        </form>
        <div className="dx-out" aria-live="polite">
          {error ? (
            <p className="dx-error" role="alert">
              {error}
            </p>
          ) : null}
          {search.isFetching ? (
            <p className="dx-status">
              <span className="dx-spin" aria-hidden="true" /> Checking…
            </p>
          ) : search.error ? (
            <p className="dx-error" role="alert">
              {search.error.message}
            </p>
          ) : !data ? (
            <p className="dx-note">
              .com.ng and .com, one price in naira including all fees.
            </p>
          ) : data.status === "disabled" ? (
            <p className="dx-note">Buying domains isn’t available yet.</p>
          ) : data.status === "invalid" ? (
            <p className="dx-error">{data.message}</p>
          ) : data.status === "offline" ? (
            <div className="dx-off">
              {saved ? (
                <p>
                  <b>Saved.</b> We’ll check {saved} and email you a link to pay
                  when it’s confirmed. It’s listed above as “Waiting for check”.
                </p>
              ) : (
                <p>
                  <b>Domain search is offline right now.</b> Save {data.domain}{" "}
                  and we’ll check it before you pay anything.
                </p>
              )}
              <div className="dx-actions">
                {saved ? null : (
                  <button
                    type="button"
                    className="dx-cta"
                    disabled={saving}
                    onClick={async () => {
                      const intent = await saveIntent(data.domain, false)
                      if (intent) setSaved(intent.domain)
                    }}
                  >
                    {saving ? "Saving…" : "Save it and check later"}
                  </button>
                )}
                <button
                  type="button"
                  className="dx-line"
                  disabled={search.isFetching}
                  onClick={() => void search.refetch()}
                >
                  Try again
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="dx-cards">
                {results.map((r) => (
                  <ResultCard
                    key={r.domain}
                    result={r}
                    picked={picked?.domain === r.domain}
                    onPick={() => {
                      setPick(r.domain)
                      setTld(r.tld)
                    }}
                  />
                ))}
              </div>
              {data.suggestions.length ? (
                <div className="dx-sugg">
                  <span>Close matches</span>
                  {data.suggestions.slice(0, 4).map((s) => (
                    <button
                      type="button"
                      key={s.domain}
                      onClick={() => {
                        const name = s.domain.slice(0, -(s.tld.length + 1))
                        setText(name)
                        setTld(s.tld)
                        setPick(s.domain)
                        setSubmitted({ query: name, tld: s.tld })
                      }}
                    >
                      {s.domain} <em>{formatMoney(s.price)}</em>
                    </button>
                  ))}
                </div>
              ) : null}
              {picked ? (
                <div className="dx-total-bar">
                  <span>
                    <b>{picked.domain}</b> · {formatMoney(picked.price)} first
                    year
                  </span>
                  <button
                    type="button"
                    className="dx-cta"
                    disabled={saving}
                    onClick={async () => {
                      const intent = await saveIntent(picked.domain, true)
                      if (intent) onPay(intent.id)
                    }}
                  >
                    {saving ? "Saving…" : "Buy"}
                    <DxIcon name="check" />
                  </button>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
      <div className="dx-right">
        <DomainBrowser
          domain={browserDomain}
          storeName={storeName}
          mode={mode}
        />
      </div>
    </section>
  )
})

function ResultCard({
  result,
  picked,
  onPick,
}: {
  result: DomainResultView
  picked: boolean
  onPick: () => void
}) {
  if (!result.purchasable)
    return (
      <div className="dx-card is-taken">
        <div className="dx-card-tld">.{result.tld}</div>
        <div className="dx-card-name">{result.domain}</div>
        <div className="dx-card-st">
          {result.available && result.isPremium
            ? "Premium · not sold here"
            : "Taken"}
        </div>
      </div>
    )
  return (
    <button
      type="button"
      className={`dx-card${picked ? " is-picked" : ""}`}
      aria-pressed={picked}
      onClick={onPick}
    >
      <div className="dx-card-tld">.{result.tld}</div>
      <div className="dx-card-name">{result.domain}</div>
      <div className="dx-card-price">
        <b>{formatMoney(result.price)}</b>
        <span>first year</span>
      </div>
      <div className="dx-card-st">Available</div>
      <span className="dx-radio" aria-hidden="true" />
    </button>
  )
}
