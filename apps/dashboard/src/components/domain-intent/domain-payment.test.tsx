import { describe, expect, mock, test } from "bun:test"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { DomainIntent } from "./model"

// A tRPC options proxy: queries read what the test seeds into the cache;
// mutations never run during a static render.
function proxy(path: string[] = []): unknown {
  return new Proxy(() => undefined, {
    get(_, key: string) {
      const name = path.join(".")
      if (key === "queryOptions")
        return (input?: unknown) => ({
          queryKey: [name, input ?? null],
          queryFn: () => new Promise(() => undefined),
        })
      if (key === "mutationOptions")
        return (options: object = {}) => ({
          ...options,
          mutationFn: async () => undefined,
        })
      if (key === "pathFilter") return () => ({ queryKey: [name] })
      if (key === "queryKey") return () => [name]
      return proxy([...path, key])
    },
  })
}
mock.module("@/trpc/client", () => ({ useTRPC: () => proxy() }))
mock.module("next/navigation", () => ({
  useRouter: () => ({ replace() {}, push() {}, refresh() {} }),
}))
mock.module("@/trpc/query-read-errors", () => ({
  readPollInterval: (_: unknown, ms: number) => ms,
}))

const { DomainPayment, ResultScreen } = await import("./domain-payment")
const { DomainConnection } = await import("./domain-connection")
const { SetupDomain } = await import("./setup-domain")

const naira = (amountMinor: number) => ({ amountMinor, currencyCode: "NGN" })
function intent(overrides: Partial<DomainIntent> = {}): DomainIntent {
  return {
    attachedToStore: true,
    createdAt: "2026-12-05T10:00:00.000Z",
    domain: "mamaputkitchen.com.ng",
    id: "intent-1",
    isPremium: false,
    lastCheckedAt: null,
    order: null,
    paidAt: null,
    payLaterAt: null,
    source: "new_business",
    status: "AVAILABLE",
    storeId: "store-1",
    tld: "com.ng",
    ...overrides,
  } as DomainIntent
}
const searchOk = (available = true) => ({
  status: "ok",
  name: "mamaputkitchen",
  checkedAt: "2026-12-05T10:00:00.000Z",
  results: [
    {
      domain: "mamaputkitchen.com.ng",
      tld: "com.ng",
      available,
      isPremium: false,
      purchasable: available,
      price: naira(940_000),
      renewal: naira(1_040_000),
    },
    {
      domain: "mamaputkitchen.com",
      tld: "com",
      available: true,
      isPremium: false,
      purchasable: true,
      price: naira(2_212_000),
      renewal: naira(2_212_000),
    },
  ],
  suggestions: available
    ? []
    : [
        {
          domain: "mamaputkitchenng.com.ng",
          tld: "com.ng",
          available: true,
          isPremium: false,
          purchasable: true,
          price: naira(940_000),
          renewal: naira(940_000),
        },
      ],
})

function render(
  seed: {
    intent?: DomainIntent | null
    search?: unknown
    profile?: unknown
  },
  element = createElement(DomainPayment, {
    intentId: "intent-1",
    surface: "page",
    storeName: "Mama Put Kitchen",
    onExit: () => undefined,
    onPaid: () => undefined,
  }),
) {
  const client = new QueryClient()
  if (seed.intent !== undefined)
    client.setQueryData(
      ["domainIntent.current", { intentId: "intent-1" }],
      seed.intent,
    )
  client.setQueryData(["domainIntent.versions", null], {
    consentVersion: "2026-07-24",
    termsVersion: "2026-07-24",
  })
  client.setQueryData(["domains.registrantProfile", null], seed.profile ?? null)
  if (seed.search)
    client.setQueryData(
      [
        "domainSearch.search",
        { query: "mamaputkitchen.com.ng", tld: "com.ng" },
      ],
      seed.search,
    )
  return renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, element),
  )
}

describe("domain payment page", () => {
  test("loading", () => {
    expect(render({})).toContain("Loading your domain")
  })

  test("unknown or other-business intent offers the dashboard", () => {
    const html = render({ intent: null })
    expect(html).toContain("We couldn’t find this domain")
    expect(html).toContain("Continue to dashboard")
  })

  test("review shows the domain, term, renewal and total", () => {
    const html = render({ intent: intent(), search: searchOk() })
    expect(html).toContain("Review your domain")
    expect(html).toContain("Registration</dt>")
    expect(html).toContain("1 year")
    expect(html).toContain("Total today")
    expect(html).toMatch(/₦\s?9,400/)
    expect(html).toMatch(/Renewal after 1 year<\/dt><dd>₦\s?10,400/)
    expect(html).toContain("Pay later")
    // No owner yet → Continue (to owner details), not Pay.
    expect(html).toContain(">Continue to owner details<")
    expect(html).toContain("mamaputkitchen.com.ng")
    expect(html).not.toContain("Sample items")
    expect(html).toContain("All fees included")
    expect(html).toContain("Mama Put Kitchen")
    expect(html).toContain("Available")
  })

  test("an unavailable quote never claims the domain is available", () => {
    const html = render({
      intent: intent(),
      search: { status: "offline", domain: "mamaputkitchen.com.ng" },
    })
    expect(html).not.toContain("> Available")
    expect(html).toContain("Can’t check now")
    expect(html).toContain("Price unconfirmed")
    expect(html).toContain("Checked before you pay")
  })

  test("saved owner skips straight to Pay", () => {
    const html = render({
      intent: intent(),
      search: searchOk(),
      profile: { id: "p1", displayName: "Ada Obi", maskedEmail: "a***@x.ng" },
    })
    expect(html).not.toContain("Owner details")
    expect(html).toContain("Owner: <b>Ada Obi</b>")
    expect(html).toMatch(/Pay ₦\s?9,400 securely/)
  })

  test("an open order's amount is used without a search", () => {
    const html = render({
      intent: intent({
        status: "AWAITING_PAYMENT",
        order: {
          id: "o1",
          paymentStatus: "PENDING",
          registrationStatus: "PENDING",
          checkoutUrl: "https://checkout.paystack.com/x",
          amount: naira(950_000),
        },
      } as Partial<DomainIntent>),
    })
    expect(html).toContain("Payment pending")
    expect(html).toMatch(/₦\s?9,500/)
  })

  test("offline search still lets them pay and says it will be checked", () => {
    const html = render({
      intent: intent({ status: "UNCHECKED" }),
      search: { status: "offline", domain: "mamaputkitchen.com.ng" },
    })
    expect(html).toContain("Checked before you pay")
    expect(html).toContain("Domain search is offline")
    expect(html).toContain("Can’t check now")
  })

  test("a name taken since it was saved shows close matches before paying", () => {
    const html = render({ intent: intent(), search: searchOk(false) })
    expect(html).toContain("was just taken")
    expect(html).toContain("mamaputkitchenng.com.ng")
    expect(html).toContain("mamaputkitchen.com")
  })

  test("paid intent offers progress", () => {
    const html = render({ intent: intent({ status: "PAID" }) })
    expect(html).toContain("is paid for")
    expect(html).toContain("See progress")
  })
})

describe("checkout result screens", () => {
  const base = {
    error: "",
    busy: false,
    switching: false,
    onExit: () => undefined,
    onSuggestion: () => undefined,
    onRetry: () => undefined,
    onCancel: () => undefined,
    onSearchAgain: () => undefined,
  }
  const screen = (view: Parameters<typeof ResultScreen>[0]["view"]) =>
    renderToStaticMarkup(createElement(ResultScreen, { ...base, view }))

  test("offline: we'll check it and send a link, then the dashboard", () => {
    const html = screen({ kind: "offline", domain: "a.com.ng" })
    expect(html).toContain("We’ll check it and send you a link")
    expect(html).toContain("Nothing was charged")
    expect(html).toContain("Continue to dashboard")
    expect(html).toContain("Try again")
  })

  test("taken: suggestions to pick", () => {
    const html = screen({
      kind: "taken",
      domain: "a.com.ng",
      suggestions: [
        {
          domain: "a-shop.com.ng",
          tld: "com.ng",
          available: true,
          isPremium: false,
          purchasable: true,
          price: naira(940_000),
          renewal: null,
        },
      ],
    })
    expect(html).toContain("a.com.ng was just taken")
    expect(html).toContain("a-shop.com.ng")
    expect(html).toContain("Search another name")
  })

  test("unavailable: premium and unpriced", () => {
    expect(
      screen({ kind: "unavailable", domain: "a.com", reason: "premium" }),
    ).toContain("premium name")
    const unpriced = screen({
      kind: "unavailable",
      domain: "a.com",
      reason: "unpriced",
    })
    expect(unpriced).toContain("couldn’t get a price")
    expect(unpriced).toContain("Try again")
    expect(unpriced).toContain("Remove this domain")
  })

  test("cancelled", () => {
    expect(screen({ kind: "cancelled", domain: "a.com" })).toContain(
      "This domain request was closed",
    )
  })
})

describe("after Paystack", () => {
  function connection(order: DomainIntent["order"]) {
    const client = new QueryClient()
    client.setQueryData(
      ["domainIntent.current", { intentId: "intent-1" }],
      intent({
        status: order?.paymentStatus === "PAID" ? "PAID" : "AWAITING_PAYMENT",
        order,
      }),
    )
    return renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(DomainConnection, {
          intentId: "intent-1",
          storeName: "Mama Put Kitchen",
          onDone: () => undefined,
        }),
      ),
    )
  }
  const order = (paymentStatus: string, registrationStatus: string) =>
    ({
      id: "o1",
      paymentStatus,
      registrationStatus,
      checkoutUrl: null,
      amount: naira(940_000),
    }) as DomainIntent["order"]

  test("animated steps follow the real status", () => {
    const html = connection(order("PAID", "REGISTERING"))
    expect(html).toContain("Connecting mamaputkitchen.com.ng")
    expect(html).toContain("Payment received")
    expect(html).toContain("Registering mamaputkitchen.com.ng")
    expect(html).toContain("Pointing it to your store")
    expect(html).toContain("Turning on HTTPS")
    expect(html).toMatch(/class="dx-cstep is-done"[^>]*>.*Payment received/)
    expect(html).toMatch(/class="dx-cstep is-now"[^>]*aria-current="step"/)
  })

  test("confirming payment and failures use words", () => {
    expect(connection(order("PENDING", "PENDING"))).toContain(
      "Confirming your payment",
    )
    expect(connection(order("REFUNDED", "FAILED"))).toContain(
      "Your payment was refunded",
    )
  })
})

describe("setup page link for a paid domain", () => {
  // Back button, email or bookmark: /setup/domain?intent=… without domainOrderId.
  test("shows the real progress, not a fixed 'registering' screen", () => {
    const client = new QueryClient()
    client.setQueryData(
      ["domainIntent.current", { intentId: "intent-1" }],
      intent({
        status: "PAID",
        order: {
          id: "o1",
          paymentStatus: "PAID",
          registrationStatus: "REGISTERED",
          checkoutUrl: null,
          amount: naira(940_000),
        } as DomainIntent["order"],
      }),
    )
    client.setQueryData(
      ["domains.list", {}],
      [{ hostname: "mamaputkitchen.com.ng", status: "ACTIVE" }],
    )
    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(SetupDomain, {
          intentId: "intent-1",
          domainOrderId: null,
          storeName: "Mama Put Kitchen",
        }),
      ),
    )
    expect(html).toContain("mamaputkitchen.com.ng is live")
    expect(html).not.toContain("is paid for")
  })
})

describe("closed domain request", () => {
  // Old link, or the sheet URL after a close match replaced the request.
  test("shows it was closed instead of offering payment", () => {
    const html = render({
      intent: intent({ status: "CANCELLED" }),
      search: searchOk(),
    })
    expect(html).toContain("This domain request was closed")
    expect(html).not.toContain("securely")
    expect(html).not.toContain("Registration</dt>")
  })
})
