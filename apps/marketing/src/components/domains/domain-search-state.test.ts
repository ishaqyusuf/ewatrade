import { describe, expect, test } from "bun:test"

import {
  type DomainResultView,
  type DomainSearchOk,
  type DomainSearchResponse,
  type DomainSearchState,
  browserPreview,
  checkingStages,
  existingBusinessUrl,
  formatMoney,
  getStartedUrl,
  initialDomainSearchState,
  newBusinessUrl,
  domainSearchReducer as reduce,
  shouldSearch,
  typedEnding,
  typedLabel,
} from "./domain-search-state"

const ngn = (major: number) => ({
  amountMinor: major * 100,
  currencyCode: "NGN",
})

function result(
  domain: string,
  overrides: Partial<DomainResultView> = {},
): DomainResultView {
  const tld = domain.endsWith(".com.ng") ? "com.ng" : "com"
  return {
    available: true,
    domain,
    isPremium: false,
    price: ngn(tld === "com.ng" ? 9400 : 22120),
    purchasable: true,
    renewal: ngn(tld === "com.ng" ? 9400 : 22120),
    tld,
    ...overrides,
  }
}

const taken = {
  available: false,
  price: null,
  purchasable: false,
  renewal: null,
}

function ok(
  results: DomainResultView[],
  suggestions: DomainResultView[] = [],
): DomainSearchOk {
  return {
    checkedAt: "2026-12-05T10:00:00.000Z",
    name: results[0]?.domain.split(".")[0] ?? "",
    results,
    status: "ok",
    suggestions,
  }
}

function searched(
  query: string,
  response: DomainSearchResponse,
  start: DomainSearchState = initialDomainSearchState(),
) {
  let state = reduce(start, { query, type: "typed" })
  state = reduce(state, {
    label: typedLabel(query) ?? "",
    requestId: 1,
    type: "search_started",
  })
  return reduce(state, { requestId: 1, response, type: "search_settled" })
}

describe("typed query", () => {
  test("reads the label and a typed ending", () => {
    expect(typedLabel("https://www.Adaeze Fabrics.com.ng/shop")).toBe(
      "adaezefabrics",
    )
    expect(typedEnding("mamaput.com")).toBe("com")
    expect(typedEnding("mamaput.com.ng")).toBe("com.ng")
    expect(typedEnding("mamaput")).toBeNull()
    expect(typedLabel("   ")).toBeNull()
  })

  test("a typed ending selects that ending", () => {
    const state = reduce(initialDomainSearchState(), {
      query: "tunde.com",
      type: "typed",
    })
    expect(state.tld).toBe("com")
  })

  test("the address bar types live before any search", () => {
    const state = reduce(initialDomainSearchState(), {
      query: "Mama Put",
      type: "typed",
    })
    expect(browserPreview(state)).toMatchObject({
      chip: "Not checked",
      mode: "typing",
      url: "mamaput.com.ng",
    })
    expect(browserPreview(initialDomainSearchState()).mode).toBe("idle")
  })

  test("clearing the field returns to idle", () => {
    const done = searched(
      "mamaput",
      ok([result("mamaput.com.ng"), result("mamaput.com")]),
    )
    const cleared = reduce(done, { query: "", type: "typed" })
    expect(cleared.phase.kind).toBe("idle")
    expect(cleared.pick).toBeNull()
  })
})

describe("checking", () => {
  test("stages advance and stop at the last", () => {
    let state = reduce(initialDomainSearchState({ query: "mamaput" }), {
      label: "mamaput",
      requestId: 1,
      type: "search_started",
    })
    expect(browserPreview(state).mode).toBe("checking")
    for (let i = 0; i < 5; i += 1)
      state = reduce(state, { requestId: 1, type: "stage_advanced" })
    expect(state.phase).toMatchObject({ kind: "checking", stage: 2 })
    expect(checkingStages("mamaput")[2]).toBe("Checking mamaput.com")
  })

  test("a stale response is ignored", () => {
    let state = reduce(initialDomainSearchState({ query: "a1" }), {
      label: "a1",
      requestId: 1,
      type: "search_started",
    })
    state = reduce(state, {
      label: "a12",
      requestId: 2,
      type: "search_started",
    })
    state = reduce(state, {
      requestId: 1,
      response: { domain: "a1.com.ng", status: "offline" },
      type: "search_settled",
    })
    expect(state.phase.kind).toBe("checking")
  })

  test("an identical settled search is not sent again", () => {
    const done = searched(
      "mamaput",
      ok([result("mamaput.com.ng"), result("mamaput.com")]),
    )
    expect(shouldSearch(done)).toBe(false)
    expect(
      shouldSearch(reduce(done, { query: "mamaputs", type: "typed" })),
    ).toBe(true)
    expect(shouldSearch(initialDomainSearchState())).toBe(false)
  })
})

describe("results", () => {
  test("typed ending wins over response order through signup and login", () => {
    const initial = reduce(initialDomainSearchState(), {
      type: "typed",
      query: "Ada Fabrics.com",
    })
    const split = reduce(initial, { type: "split_ending" })
    expect(split.query).toBe("Ada Fabrics")
    const response = ok([result("adafabrics.com.ng"), result("adafabrics.com")])
    for (const state of [initial, split]) {
      const done = searched(state.query, response, state)
      expect(done.tld).toBe("com")
      expect(browserPreview(done).url).toBe("adafabrics.com")
      const { choice } = reduce(done, { type: "get_started" })
      expect(choice?.domain).toBe("adafabrics.com")
      const intent = { domain: choice?.domain ?? "", token: "tok_test" }
      const urls = {
        signupUrl: "https://app.ewatrade.com/signup",
        loginUrl: "https://app.ewatrade.com/login",
      }
      expect(getStartedUrl("new_business", urls, intent)).toEndWith(
        "?domain=adafabrics.com&intent=tok_test",
      )
      const login = new URL(getStartedUrl("existing_business", urls, intent))
      expect(login.searchParams.get("next")).toBe(
        "/settings/domains?domain=adafabrics.com&intent=tok_test",
      )
    }
  })

  test("available: picks the chosen ending and previews it", () => {
    const state = searched(
      "mamaput",
      ok([result("mamaput.com.ng"), result("mamaput.com")]),
    )
    expect(state.phase.kind).toBe("result")
    expect(state.pick).toBe("mamaput.com.ng")
    expect(browserPreview(state)).toMatchObject({
      chip: "Available",
      label: "mamaput",
      mode: "available",
      url: "mamaput.com.ng",
    })
  })

  test("taken chosen ending falls back to the other ending", () => {
    const state = searched(
      "bellefoods",
      ok(
        [result("bellefoods.com.ng", taken), result("bellefoods.com")],
        [result("bellefoodsng.com.ng")],
      ),
    )
    expect(state.pick).toBe("bellefoods.com")
    expect(state.tld).toBe("com")
    expect(reduce(state, { type: "get_started" }).choice?.domain).toBe(
      "bellefoods.com",
    )
  })

  test("both taken: no pick, taken preview, suggestions pickable", () => {
    let state = searched(
      "shop",
      ok(
        [result("shop.com.ng", taken), result("shop.com", taken)],
        [result("shopng.com.ng"), result("getshop.com.ng")],
      ),
    )
    expect(state.pick).toBeNull()
    expect(browserPreview(state)).toMatchObject({
      mode: "taken",
      url: "shop.com.ng",
    })
    expect(reduce(state, { type: "get_started" }).choice).toBeNull()
    state = reduce(state, {
      domain: "getshop.com.ng",
      type: "suggestion_picked",
    })
    expect(state.pick).toBe("getshop.com.ng")
    expect(browserPreview(state).mode).toBe("available")
  })

  test("premium is shown but cannot be picked", () => {
    const premium = result("fashion.com", {
      isPremium: true,
      price: ngn(1850000),
      purchasable: false,
    })
    let state = searched(
      "fashion.com",
      ok([premium, result("fashion.com.ng", taken)]),
    )
    expect(state.pick).toBeNull()
    expect(browserPreview(state)).toMatchObject({
      chip: "Premium",
      mode: "premium",
    })
    state = reduce(state, { domain: "fashion.com", type: "picked" })
    expect(state.pick).toBeNull()
  })

  test("switching ending picks that card without a new search", () => {
    let state = searched(
      "mamaput",
      ok([result("mamaput.com.ng"), result("mamaput.com")]),
    )
    state = reduce(state, { tld: "com", type: "tld_selected" })
    expect(state.pick).toBe("mamaput.com")
    expect(shouldSearch(state)).toBe(false)
  })

  test("invalid shows the server message", () => {
    const state = searched("-bad-", {
      message: "It can’t start or end with a hyphen.",
      status: "invalid",
    })
    expect(state.phase).toEqual({
      kind: "invalid",
      message: "It can’t start or end with a hyphen.",
    })
  })

  test("disabled hides the section", () => {
    expect(searched("mamaput", { status: "disabled" }).disabled).toBe(true)
  })

  test("too many requests and errors", () => {
    let state = reduce(initialDomainSearchState({ query: "x1" }), {
      label: "x1",
      requestId: 1,
      type: "search_started",
    })
    expect(
      reduce(state, {
        reason: "rate_limited",
        requestId: 1,
        type: "search_failed",
      }).phase.kind,
    ).toBe("rate_limited")
    state = reduce(state, {
      reason: "error",
      requestId: 1,
      type: "search_failed",
    })
    expect(state.phase.kind).toBe("error")
    expect(shouldSearch(state)).toBe(true)
  })
})

describe("offline and Get started", () => {
  test("offline: continue opens an unchecked choice", () => {
    let state = searched("mamaput", {
      domain: "mamaput.com.ng",
      status: "offline",
    })
    expect(browserPreview(state)).toMatchObject({
      chip: "Can’t check now",
      mode: "offline",
      url: "mamaput.com.ng",
    })
    expect(shouldSearch(state)).toBe(true) // Try again is allowed
    state = reduce(state, { type: "continue_offline" })
    expect(state.choice).toEqual({
      checked: false,
      domain: "mamaput.com.ng",
      error: null,
      starting: null,
    })
    expect(browserPreview(state).mode).toBe("unchecked")
  })

  test("get started: one intent at a time, errors reopen the choice", () => {
    let state = searched(
      "mamaput",
      ok([result("mamaput.com.ng"), result("mamaput.com")]),
    )
    state = reduce(state, { type: "get_started" })
    expect(state.choice).toMatchObject({
      checked: true,
      domain: "mamaput.com.ng",
    })
    state = reduce(state, { source: "new_business", type: "intent_started" })
    expect(state.choice?.starting).toBe("new_business")
    // Double click on the other option is ignored while starting.
    expect(
      reduce(state, { source: "existing_business", type: "intent_started" })
        .choice?.starting,
    ).toBe("new_business")
    state = reduce(state, { message: "Try again.", type: "intent_failed" })
    expect(state.choice).toMatchObject({ error: "Try again.", starting: null })
    expect(reduce(state, { type: "choice_closed" }).choice).toBeNull()
  })

  test("typing a new name closes the choice", () => {
    let state = searched(
      "mamaput",
      ok([result("mamaput.com.ng"), result("mamaput.com")]),
    )
    state = reduce(state, { type: "get_started" })
    expect(
      reduce(state, { query: "mamaputs", type: "typed" }).choice,
    ).toBeNull()
  })
})

describe("URLs", () => {
  const input = { domain: "mamaput.com.ng", token: "tok_A-b9" }

  test("new business goes to signup with domain and intent", () => {
    expect(newBusinessUrl("https://app.ewatrade.com/signup", input)).toBe(
      "https://app.ewatrade.com/signup?domain=mamaput.com.ng&intent=tok_A-b9",
    )
    // Keeps an existing access token query.
    expect(
      newBusinessUrl("https://app.ewatrade.com/signup?access_token=x", input),
    ).toBe(
      "https://app.ewatrade.com/signup?access_token=x&domain=mamaput.com.ng&intent=tok_A-b9",
    )
  })

  test("existing business signs in with an encoded next", () => {
    const url = existingBusinessUrl("https://app.ewatrade.com/login", input)
    expect(url).toBe(
      "https://app.ewatrade.com/login?next=%2Fsettings%2Fdomains%3Fdomain%3Dmamaput.com.ng%26intent%3Dtok_A-b9",
    )
    expect(new URL(url).searchParams.get("next")).toBe(
      "/settings/domains?domain=mamaput.com.ng&intent=tok_A-b9",
    )
  })

  test("getStartedUrl routes by source", () => {
    const urls = {
      loginUrl: "https://app.ewatrade.com/login",
      signupUrl: "https://app.ewatrade.com/signup",
    }
    expect(getStartedUrl("new_business", urls, input)).toContain("/signup?")
    expect(getStartedUrl("existing_business", urls, input)).toContain(
      "/login?next=",
    )
  })

  test("money", () => {
    expect(formatMoney(ngn(9400))).toBe("₦9,400")
    expect(formatMoney({ amountMinor: 1500, currencyCode: "USD" })).toBe(
      "USD 15",
    )
    expect(formatMoney(null)).toBeNull()
  })
})

test("editing during debounce discards stale responses and errors", () => {
  const checking = reduce(initialDomainSearchState({ query: "obi" }), {
    type: "search_started",
    label: "obi",
    requestId: 7,
  })
  for (const query of ["obinna", ""]) {
    const edited = reduce(checking, { type: "typed", query })
    expect(
      reduce(edited, {
        type: "search_settled",
        requestId: 7,
        response: ok([result("obi.com.ng")]),
      }),
    ).toBe(edited)
    expect(
      reduce(edited, {
        type: "search_failed",
        requestId: 7,
        reason: "rate_limited",
      }),
    ).toBe(edited)
  }
})

test("changing the name immediately revokes the previous selection", () => {
  const found = searched("obi", ok([result("obi.com.ng")]))
  const edited = reduce(found, { type: "typed", query: "obinna" })
  expect(browserPreview(edited).url).toBe("obinna.com.ng")
  expect(reduce(edited, { type: "get_started" }).choice).toBeNull()
})

test("split typed ending preserves store name, results and subsequent ending changes", () => {
  const done = searched(
    "Ada Fabrics.com",
    ok([result("adafabrics.com"), result("adafabrics.com.ng")]),
  )
  const split = reduce(done, { type: "split_ending" })
  expect(split.query).toBe("Ada Fabrics")
  expect(split.tld).toBe("com")
  expect(shouldSearch(split)).toBe(false)
  const next = reduce(split, { type: "picked", domain: "adafabrics.com.ng" })
  expect(shouldSearch(next)).toBe(false)
  expect(browserPreview(next).url).toBe("adafabrics.com.ng")
})
