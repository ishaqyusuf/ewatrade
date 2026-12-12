/**
 * Marketing domain search: pure state machine, preview derivation and the
 * Get started URLs. No React, no network: the section component feeds
 * actions in and renders what this module derives.
 *
 * The server (`domainSearch.search`, `domainIntent.create`) is the authority
 * on names and prices. The client parse below only drives the live address
 * bar while the visitor types.
 */

export type DomainTld = "com.ng" | "com"
export const DOMAIN_TLDS: readonly DomainTld[] = ["com.ng", "com"]

export type Money = { amountMinor: number; currencyCode: string }

export type DomainResultView = {
  available: boolean
  domain: string
  isPremium: boolean
  price: Money | null
  purchasable: boolean
  renewal: Money | null
  tld: DomainTld
}

export type DomainSearchOk = {
  status: "ok"
  name: string
  checkedAt: string
  results: DomainResultView[]
  suggestions: DomainResultView[]
}

export type DomainSearchResponse =
  | DomainSearchOk
  | { status: "offline"; domain: string }
  | { status: "invalid"; message: string }
  | { status: "disabled" }

export type IntentSource = "new_business" | "existing_business"

/** Staged copy while a search is in flight (cosmetic; one request). */
export function checkingStages(label: string) {
  return [
    "Sending to domain search",
    `Checking ${label}.com.ng`,
    `Checking ${label}.com`,
  ]
}

export type DomainSearchPhase =
  | { kind: "idle" }
  | { kind: "checking"; requestId: number; label: string; stage: number }
  | { kind: "result"; response: DomainSearchOk }
  | { kind: "offline"; domain: string }
  | { kind: "invalid"; message: string }
  | { kind: "rate_limited" }
  | { kind: "error" }

/** The in-place "what is it for?" step after Get started / Continue. */
export type DomainChoice = {
  domain: string
  /** false when search was offline: the intent is created unchecked. */
  checked: boolean
  starting: IntentSource | null
  error: string | null
}

export type DomainSearchState = {
  query: string
  tld: DomainTld
  phase: DomainSearchPhase
  /** Picked comparison card / suggestion (a purchasable domain). */
  pick: string | null
  choice: DomainChoice | null
  /** Hide the whole section (launch gate off). */
  disabled: boolean
  /** query+tld of the last settled search, to skip identical repeats. */
  lastSearchKey: string | null
}

export function initialDomainSearchState(
  init: Partial<Pick<DomainSearchState, "query" | "tld" | "disabled">> = {},
): DomainSearchState {
  return {
    choice: null,
    disabled: init.disabled ?? false,
    lastSearchKey: null,
    phase: { kind: "idle" },
    pick: null,
    query: init.query ?? "",
    tld: init.tld ?? "com.ng",
  }
}

export type DomainSearchAction =
  | { type: "typed"; query: string }
  | { type: "split_ending" }
  | { type: "tld_selected"; tld: DomainTld }
  | { type: "search_started"; requestId: number; label: string }
  | { type: "stage_advanced"; requestId: number }
  | {
      type: "search_settled"
      requestId: number
      response: DomainSearchResponse
    }
  | {
      type: "search_failed"
      requestId: number
      reason: "rate_limited" | "error"
    }
  | { type: "picked"; domain: string }
  | { type: "suggestion_picked"; domain: string }
  | { type: "get_started" }
  | { type: "continue_offline" }
  | { type: "choice_closed" }
  | { type: "intent_started"; source: IntentSource }
  | { type: "intent_failed"; message: string }
  | { type: "disabled" }

export function searchKey(query: string, tld: DomainTld) {
  return `${query.trim().toLowerCase()}|${tld}`
}

export function findResult(state: DomainSearchState, domain: string) {
  if (state.phase.kind !== "result") return null
  const { results, suggestions } = state.phase.response
  return (
    results.find((item) => item.domain === domain) ??
    suggestions.find((item) => item.domain === domain) ??
    null
  )
}

/** Default pick: the chosen ending if purchasable, else the other ending. */
export function defaultPick(response: DomainSearchOk, tld: DomainTld) {
  const purchasable = response.results.filter((item) => item.purchasable)
  return (
    purchasable.find((item) => item.tld === tld)?.domain ??
    purchasable[0]?.domain ??
    null
  )
}

export function domainSearchReducer(
  state: DomainSearchState,
  action: DomainSearchAction,
): DomainSearchState {
  switch (action.type) {
    case "typed": {
      // Invalidate immediately, even before the next debounce fires.
      return initialDomainSearchState({
        disabled: state.disabled,
        query: action.query,
        tld: typedEnding(action.query) ?? state.tld,
      })
    }
    case "split_ending": {
      if (!typedEnding(state.query)) return state
      const query = businessName(state.query)
      if (!query || typedLabel(query) !== typedLabel(state.query)) return state
      return {
        ...state,
        query,
        lastSearchKey: state.lastSearchKey ? searchKey(query, state.tld) : null,
      }
    }
    case "tld_selected": {
      if (state.phase.kind === "result") {
        const match = state.phase.response.results.find(
          (item) => item.tld === action.tld,
        )
        if (match) {
          return {
            ...state,
            choice: null,
            // Both endings were checked together: no new search needed.
            lastSearchKey: searchKey(state.query, action.tld),
            pick: match.purchasable ? match.domain : null,
            tld: action.tld,
          }
        }
      }
      return initialDomainSearchState({
        disabled: state.disabled,
        query: state.query,
        tld: action.tld,
      })
    }
    case "search_started":
      return {
        ...state,
        choice: null,
        phase: {
          kind: "checking",
          label: action.label,
          requestId: action.requestId,
          stage: 0,
        },
        pick: null,
      }
    case "stage_advanced": {
      const { phase } = state
      if (phase.kind !== "checking" || phase.requestId !== action.requestId)
        return state
      const last = checkingStages(phase.label).length - 1
      return {
        ...state,
        phase: { ...phase, stage: Math.min(phase.stage + 1, last) },
      }
    }
    case "search_settled": {
      if (
        state.phase.kind !== "checking" ||
        action.requestId !== state.phase.requestId
      )
        return state
      const { response } = action
      const key = searchKey(state.query, state.tld)
      switch (response.status) {
        case "disabled":
          return { ...state, disabled: true, phase: { kind: "idle" } }
        case "invalid":
          return {
            ...state,
            lastSearchKey: key,
            phase: { kind: "invalid", message: response.message },
          }
        case "offline":
          return {
            ...state,
            lastSearchKey: null,
            phase: { domain: response.domain, kind: "offline" },
          }
        case "ok": {
          const chosenTld = typedEnding(state.query) ?? state.tld
          const pick = defaultPick(response, chosenTld)
          const pickTld = response.results.find(
            (item) => item.domain === pick,
          )?.tld
          return {
            ...state,
            lastSearchKey: searchKey(state.query, pickTld ?? chosenTld),
            phase: { kind: "result", response },
            pick,
            tld: pickTld ?? chosenTld,
          }
        }
      }
      return state
    }
    case "search_failed":
      if (
        state.phase.kind !== "checking" ||
        action.requestId !== state.phase.requestId
      )
        return state
      return {
        ...state,
        lastSearchKey: null,
        phase: { kind: action.reason },
      }
    case "picked":
    case "suggestion_picked": {
      const result = findResult(state, action.domain)
      if (!result?.purchasable) return state
      return {
        ...state,
        choice: null,
        pick: result.domain,
        tld: result.tld,
        lastSearchKey: searchKey(state.query, result.tld),
      }
    }
    case "get_started": {
      if (!state.pick) return state
      const result = findResult(state, state.pick)
      if (!result?.purchasable) return state
      return {
        ...state,
        choice: {
          checked: true,
          domain: result.domain,
          error: null,
          starting: null,
        },
      }
    }
    case "continue_offline":
      if (state.phase.kind !== "offline") return state
      return {
        ...state,
        choice: {
          checked: false,
          domain: state.phase.domain,
          error: null,
          starting: null,
        },
      }
    case "choice_closed":
      return { ...state, choice: null }
    case "intent_started":
      if (!state.choice || state.choice.starting) return state
      return {
        ...state,
        choice: { ...state.choice, error: null, starting: action.source },
      }
    case "intent_failed":
      if (!state.choice) return state
      return {
        ...state,
        choice: { ...state.choice, error: action.message, starting: null },
      }
    case "disabled":
      return { ...state, disabled: true }
  }
}

/** Whether a typed query should be sent now (debounced typing or submit). */
export function shouldSearch(state: DomainSearchState) {
  const label = typedLabel(state.query)
  if (!label) return false
  return searchKey(state.query, state.tld) !== state.lastSearchKey
}

// ---------------------------------------------------------------------------
// Live address bar (client-side only; the server decides validity)
// ---------------------------------------------------------------------------

export function businessName(query: string) {
  return query
    .trim()
    .replace(/^([a-z]+:\/\/)?(www\.)?/i, "")
    .split(/[/?#]/)[0]
    ?.replace(/\.(com\.ng|com)\.?$/i, "")
    .trim()
}

function cleanHost(query: string) {
  return (
    query
      .trim()
      .toLowerCase()
      .replace(/^[a-z]+:\/\//, "")
      .split(/[/?#]/)[0]
      ?.replace(/\.$/, "")
      .replace(/^www\./, "")
      .replace(/\s+/g, "") ?? ""
  )
}

export function typedEnding(query: string): DomainTld | null {
  const host = cleanHost(query)
  if (host.endsWith(".com.ng")) return "com.ng"
  if (host.endsWith(".com")) return "com"
  return null
}

/** "Adaeze Fabrics.com.ng" → "adaezefabrics"; null when nothing usable. */
export function typedLabel(query: string) {
  const host = cleanHost(query)
  const ending = typedEnding(query)
  const label = ending ? host.slice(0, -(ending.length + 1)) : host
  const cleaned = label.replace(/[^a-z0-9-]/g, "")
  return cleaned || null
}

export type BrowserMode =
  | "idle"
  | "typing"
  | "checking"
  | "available"
  | "taken"
  | "premium"
  | "offline"
  | "unchecked"

export type BrowserPreview = {
  mode: BrowserMode
  /** Full domain in the address bar, or null for the placeholder. */
  url: string | null
  /** Label used to title the sample store. */
  label: string | null
  chip: string | null
}

const chips: Record<BrowserMode, string | null> = {
  available: "Available",
  checking: "Checking",
  idle: null,
  offline: "Can’t check now",
  premium: "Premium",
  taken: "Taken",
  typing: "Not checked",
  unchecked: "Not checked yet",
}

function labelOf(domain: string) {
  return domain.replace(/\.(com\.ng|com)$/, "")
}

export function browserPreview(state: DomainSearchState): BrowserPreview {
  const build = (mode: BrowserMode, url: string | null): BrowserPreview => ({
    chip: chips[mode],
    label: url ? labelOf(url) : null,
    mode,
    url,
  })
  if (state.choice) {
    return build(
      state.choice.checked ? "available" : "unchecked",
      state.choice.domain,
    )
  }
  const label = typedLabel(state.query)
  const typed = label ? `${label}.${state.tld}` : null
  const { phase } = state
  switch (phase.kind) {
    case "checking":
      return build("checking", typed ?? `${phase.label}.${state.tld}`)
    case "offline":
      return build("offline", phase.domain)
    case "result": {
      const pick = state.pick ? findResult(state, state.pick) : null
      const shown =
        pick ??
        phase.response.results.find((item) => item.tld === state.tld) ??
        phase.response.results[0]
      if (!shown) return build(typed ? "typing" : "idle", typed)
      if (shown.purchasable) return build("available", shown.domain)
      // Premium or not yet priced: shown, not sold at launch.
      if (shown.available) return build("premium", shown.domain)
      return build("taken", shown.domain)
    }
    default:
      return build(typed ? "typing" : "idle", typed)
  }
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function formatMoney(money: Money | null) {
  if (!money) return null
  const major = Math.round(money.amountMinor / 100)
  const amount = new Intl.NumberFormat("en-NG", {
    maximumFractionDigits: 0,
  }).format(major)
  return money.currencyCode === "NGN"
    ? `₦${amount}`
    : `${money.currencyCode} ${amount}`
}

export function storeTitle(label: string | null) {
  if (!label) return "Your business"
  return label
    .replace(/-+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase())
}

// ---------------------------------------------------------------------------
// Get started URLs (Phase 4 receives exactly these)
// ---------------------------------------------------------------------------

/** `<dashboard>/signup?domain=<domain>&intent=<token>` */
export function newBusinessUrl(
  signupUrl: string,
  input: { domain: string; token: string },
) {
  const url = new URL(signupUrl)
  url.searchParams.set("domain", input.domain)
  url.searchParams.set("intent", input.token)
  return url.toString()
}

/** `<dashboard>/login?next=<encoded /settings/domains?domain=…&intent=…>` */
export function existingBusinessUrl(
  loginUrl: string,
  input: { domain: string; token: string },
) {
  const next = `/settings/domains?domain=${encodeURIComponent(input.domain)}&intent=${encodeURIComponent(input.token)}`
  const url = new URL(loginUrl)
  url.searchParams.set("next", next)
  return url.toString()
}

export function getStartedUrl(
  source: IntentSource,
  urls: { signupUrl: string; loginUrl: string },
  input: { domain: string; token: string },
) {
  return source === "new_business"
    ? newBusinessUrl(urls.signupUrl, input)
    : existingBusinessUrl(urls.loginUrl, input)
}
