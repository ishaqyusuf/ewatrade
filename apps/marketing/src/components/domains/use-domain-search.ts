import { captureMarketingError } from "@/observability/sentry"
import { useTRPCClient } from "@/trpc/client"
import { TRPCClientError } from "@trpc/client"
import { useCallback, useEffect, useReducer, useRef } from "react"
import {
  type IntentSource,
  domainSearchReducer,
  getStartedUrl,
  initialDomainSearchState,
  searchKey,
  shouldSearch,
  typedLabel,
} from "./domain-search-state"

/** Typing pause before a search is sent (the API allows 30/min per network). */
const TYPING_DEBOUNCE_MS = 750
const STAGE_MS = 520

function isRateLimited(error: unknown) {
  return (
    error instanceof TRPCClientError &&
    (error.data as { code?: string } | undefined)?.code === "TOO_MANY_REQUESTS"
  )
}

export function useDomainSearch({
  signupEnabled,
  loginHref,
  startHref,
}: { signupEnabled: boolean; loginHref: string; startHref: string }) {
  const client = useTRPCClient()
  const [state, dispatch] = useReducer(
    domainSearchReducer,
    undefined,
    initialDomainSearchState,
  )
  const requestRef = useRef(0)
  const stateRef = useRef(state)
  stateRef.current = state
  const panelRef = useRef<HTMLDivElement>(null)

  const runSearch = useCallback(
    async (force = false) => {
      const current = stateRef.current
      const label = typedLabel(current.query)
      if (
        current.disabled ||
        current.choice ||
        current.phase.kind === "checking"
      )
        return
      if (!label && !force) return
      if (!force && !shouldSearch(current)) return
      const requestId = ++requestRef.current
      dispatch({ label: label ?? "", requestId, type: "search_started" })
      try {
        const response = await client.domainSearch.search.query({
          // A business name may have spaces; a domain cannot.
          query: current.query.replace(/\s+/g, ""),
          tld: current.tld,
        })
        dispatch({ requestId, response, type: "search_settled" })
      } catch (error) {
        if (!isRateLimited(error))
          captureMarketingError(error, "marketing.domain_search")
        dispatch({
          reason: isRateLimited(error) ? "rate_limited" : "error",
          requestId,
          type: "search_failed",
        })
      }
    },
    [client],
  )

  // Debounced search while typing.
  const typedKey = searchKey(state.query, state.tld)
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run only when the typed name or ending changes
  useEffect(() => {
    if (state.phase.kind !== "idle" || !typedLabel(stateRef.current.query))
      return
    const timer = window.setTimeout(() => void runSearch(), TYPING_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [typedKey, runSearch, state.phase.kind])

  // Staged "checking" copy while one request is in flight.
  const checkingId =
    state.phase.kind === "checking" ? state.phase.requestId : null
  useEffect(() => {
    if (checkingId === null) return
    const timer = window.setInterval(
      () => dispatch({ requestId: checkingId, type: "stage_advanced" }),
      STAGE_MS,
    )
    return () => window.clearInterval(timer)
  }, [checkingId])

  // Bring the in-place choice into view on small screens.
  const choiceDomain = state.choice?.domain
  useEffect(() => {
    if (!choiceDomain || !panelRef.current) return
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches
    const rect = panelRef.current.getBoundingClientRect()
    if (rect.top < 0 || rect.top > window.innerHeight * 0.6)
      panelRef.current.scrollIntoView({
        behavior: reduce ? "auto" : "smooth",
        block: "start",
      })
  }, [choiceDomain])

  async function start(source: IntentSource) {
    const choice = stateRef.current.choice
    if (
      !choice ||
      choice.starting ||
      (source === "new_business" && !signupEnabled)
    )
      return
    dispatch({ source, type: "intent_started" })
    try {
      const created = await client.domainIntent.create.mutate({
        checked: choice.checked,
        domain: choice.domain,
        source,
      })
      if (created.status === "disabled") {
        dispatch({ type: "disabled" })
        return
      }
      if (created.status === "invalid") {
        dispatch({ message: created.message, type: "intent_failed" })
        return
      }
      window.location.assign(
        getStartedUrl(
          source,
          {
            loginUrl: loginHref,
            signupUrl: startHref,
          },
          { domain: created.domain, token: created.token },
        ),
      )
    } catch (error) {
      if (!isRateLimited(error))
        captureMarketingError(error, "marketing.domain_intent")
      dispatch({
        message: isRateLimited(error)
          ? "Too many tries from your network. Wait a minute, then pick again."
          : "We couldn’t save your domain. Check your connection and try again.",
        type: "intent_failed",
      })
    }
  }

  return { state, dispatch, runSearch, start, panelRef }
}
