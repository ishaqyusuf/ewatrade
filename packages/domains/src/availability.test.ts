import { describe, expect, test } from "bun:test"

import {
  DomainAvailabilityUnknownError,
  createDomainAvailabilityChecker,
  readDynadotSearch,
} from "./availability"
import { Go54DomainProvider } from "./go54"
import { OpenproviderDomainProvider } from "./openprovider"

function noDns() {
  return Promise.reject(
    Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" }),
  )
}

function fetchFrom(routes: Record<string, () => Response | Promise<Response>>) {
  const calls: string[] = []
  const fake = (async (input: RequestInfo | URL) => {
    const url = String(input)
    calls.push(url)
    const match = Object.entries(routes).find(([prefix]) =>
      url.startsWith(prefix),
    )
    if (!match) throw new Error(`unexpected ${url}`)
    return match[1]()
  }) as unknown as typeof fetch
  return { calls, fake }
}

describe("domain availability checker", () => {
  test("a name with nameservers is taken, even if RDAP is down", async () => {
    const { fake } = fetchFrom({
      "https://rdap.nic.net.ng": () =>
        new Response("bad gateway", { status: 502 }),
    })
    const check = createDomainAvailabilityChecker({
      fetch: fake,
      resolveNs: async () => ["ns1.example.net"],
    })
    expect(await check("Acme.com.ng")).toEqual({
      available: false,
      domain: "acme.com.ng",
      isPremium: false,
      source: "dns",
    })
  })

  test("RDAP 404 means free and 200 means taken", async () => {
    const { calls, fake } = fetchFrom({
      "https://rdap.verisign.com/com/v1/domain/free.com": () =>
        new Response(null, { status: 404 }),
      "https://rdap.nic.net.ng/domain/taken.com.ng": () =>
        Response.json({ ldhName: "taken.com.ng" }),
    })
    const check = createDomainAvailabilityChecker({
      fetch: fake,
      resolveNs: noDns,
    })
    expect(await check("free.com")).toMatchObject({
      available: true,
      source: "rdap",
    })
    expect(await check("taken.com.ng")).toMatchObject({
      available: false,
      source: "rdap",
    })
    expect(calls).toEqual([
      "https://rdap.verisign.com/com/v1/domain/free.com",
      "https://rdap.nic.net.ng/domain/taken.com.ng",
    ])
  })

  test("falls back to Dynadot when NiRA fails, then skips NiRA while it cools down", async () => {
    let clock = 0
    const { calls, fake } = fetchFrom({
      "https://rdap.nic.net.ng": () =>
        new Response("bad gateway", { status: 502 }),
      "https://api.dynadot.com/api3.json": () =>
        Response.json({
          SearchResponse: {
            ResponseCode: "0",
            SearchResults: [
              {
                Available: "yes",
                DomainName: "amana.com.ng",
                Price: "3.10 in USD and domain is not premium",
              },
            ],
          },
        }),
    })
    const check = createDomainAvailabilityChecker({
      dynadotApiKey: "dyn-key",
      fetch: fake,
      now: () => clock,
      resolveNs: noDns,
    })
    expect(await check("amana.com.ng")).toEqual({
      available: true,
      domain: "amana.com.ng",
      isPremium: false,
      source: "dynadot",
    })
    clock = 30_000
    await check("amana.com.ng")
    expect(calls.filter((url) => url.includes("rdap.nic.net.ng"))).toHaveLength(
      1,
    )
    const dynadot = new URL(calls.find((url) => url.includes("dynadot")) ?? "")
    expect(Object.fromEntries(dynadot.searchParams)).toEqual({
      command: "search",
      domain0: "amana.com.ng",
      key: "dyn-key",
      show_price: "1",
    })
  })

  test("says it could not check, never guesses, and keeps the key out of the message", async () => {
    const { fake } = fetchFrom({
      "https://rdap.nic.net.ng": () =>
        new Response("bad gateway", { status: 502 }),
      "https://api.dynadot.com/api3.json": () => {
        throw new Error(
          "fetch failed for https://api.dynadot.com/api3.json?key=dyn-key",
        )
      },
    })
    const check = createDomainAvailabilityChecker({
      dynadotApiKey: "dyn-key",
      fetch: fake,
      resolveNs: noDns,
    })
    const error = await check("amana.com.ng").catch((caught) => caught)
    expect(error).toBeInstanceOf(DomainAvailabilityUnknownError)
    expect(String(error.message)).not.toContain("dyn-key")
    expect(error.reasons).toEqual([
      "rdap 502",
      expect.stringContaining("[key]"),
    ])
  })

  test("uses Openprovider for .com.ng when NiRA is unavailable", async () => {
    const { fake } = fetchFrom({
      "https://rdap.nic.net.ng": () =>
        new Response("bad gateway", { status: 502 }),
      "https://api.openprovider.eu/v1beta/auth/login": () =>
        Response.json({ data: { token: "test-token" } }),
      "https://api.openprovider.eu/v1beta/domains/check": () =>
        Response.json({ data: { results: [{ status: "free" }] } }),
    })
    const provider = new OpenproviderDomainProvider({
      fetch: fake,
      password: "test-password",
      username: "tester",
    })
    const check = createDomainAvailabilityChecker({
      checkWithOpenprovider: (domain) => provider.checkAvailability(domain),
      fetch: fake,
      resolveNs: noDns,
    })
    expect(await check("amana.com.ng")).toEqual({
      available: true,
      domain: "amana.com.ng",
      isPremium: false,
      source: "openprovider",
    })
  })

  test("keeps .com.ng unknown when Openprovider gives no usable verdict", async () => {
    const { fake } = fetchFrom({
      "https://rdap.nic.net.ng": () =>
        new Response("bad gateway", { status: 502 }),
      "https://api.openprovider.eu/v1beta/auth/login": () =>
        Response.json({ data: { token: "test-token" } }),
      "https://api.openprovider.eu/v1beta/domains/check": () =>
        Response.json({ data: { results: [{ status: "unknown" }] } }),
    })
    const provider = new OpenproviderDomainProvider({
      fetch: fake,
      password: "test-password",
      username: "tester",
    })
    const check = createDomainAvailabilityChecker({
      checkWithOpenprovider: (domain) => provider.checkAvailability(domain),
      fetch: fake,
      resolveNs: noDns,
    })
    await expect(check("amana.com.ng")).rejects.toThrow(
      "openprovider unavailable",
    )
  })

  test("without a Dynadot key an RDAP outage is reported as unknown", async () => {
    const { fake } = fetchFrom({
      "https://rdap.nic.net.ng": () =>
        new Response("bad gateway", { status: 502 }),
    })
    const check = createDomainAvailabilityChecker({
      fetch: fake,
      resolveNs: noDns,
    })
    await expect(check("amana.com.ng")).rejects.toThrow(
      "dynadot not configured",
    )
  })

  test("passes on Dynadot's own error, such as a bad key", async () => {
    const { fake } = fetchFrom({
      "https://rdap.nic.net.ng": () => new Response("down", { status: 502 }),
      "https://api.dynadot.com/api3.json": () =>
        Response.json({
          Response: { Error: "invalid key", ResponseCode: "-1" },
        }),
    })
    const check = createDomainAvailabilityChecker({
      dynadotApiKey: "bad",
      fetch: fake,
      resolveNs: noDns,
    })
    await expect(check("amana.com.ng")).rejects.toThrow(
      "dynadot 200 (invalid key)",
    )
  })

  test("reads Dynadot's answer and premium flag", () => {
    const answer = (Available: string, Price: string, code = "0") => ({
      SearchResponse: {
        ResponseCode: code,
        SearchResults: [{ Available, DomainName: "x.com", Price }],
      },
    })
    expect(readDynadotSearch(answer("no", ""), "x.com")).toEqual({
      available: false,
      isPremium: false,
    })
    expect(
      readDynadotSearch(
        answer("yes", "900.00 in USD and domain is premium"),
        "x.com",
      ),
    ).toEqual({ available: true, isPremium: true })
    expect(readDynadotSearch(answer("yes", "", "-1"), "x.com")).toBeNull()
    expect(readDynadotSearch({}, "x.com")).toBeNull()
  })
})

describe("GO54 with an availability checker", () => {
  test("answers from the checker and prices from /tlds/pricing (cached)", async () => {
    const requests: string[] = []
    const provider = new Go54DomainProvider({
      apiKey: "secret",
      availability: async (domain) => ({
        available: true,
        domain,
        isPremium: false,
        source: "rdap",
      }),
      baseUrl: "https://go54.test",
      fetch: (async (input: RequestInfo | URL) => {
        requests.push(String(input))
        return Response.json([
          {
            currencyCode: "NGN",
            registrationPrice: "3000.00",
            renewalPrice: "7200.00",
            tld: ".com.ng",
          },
          {
            currencyCode: "USD",
            registrationPrice: "2.01",
            renewalPrice: "4.82",
            tld: ".com.ng",
          },
        ])
      }) as unknown as typeof fetch,
      username: "owner@example.com",
    })

    const first = await provider.checkAvailability("amana.com.ng")
    await provider.checkAvailability("other.com.ng")
    expect(first).toEqual({
      available: true,
      domain: "amana.com.ng",
      isPremium: false,
      provider: "GO54",
      registrationPrice: { amountMinor: 300_000, currencyCode: "NGN" },
      renewalPrice: { amountMinor: 720_000, currencyCode: "NGN" },
    })
    expect(requests).toEqual(["https://go54.test/tlds/pricing"])
  })
})

describe("GO54 price list cache", () => {
  test("serves the last price list while a refresh is still loading", async () => {
    let clock = 0
    let price = "3000.00"
    let release: () => void = () => {}
    let slow = false
    const provider = new Go54DomainProvider({
      apiKey: "secret",
      baseUrl: "https://go54.test",
      fetch: (async () => {
        if (slow) {
          await new Promise<void>((resolve) => {
            release = resolve
          })
        }
        return Response.json([
          { currencyCode: "NGN", registrationPrice: price, tld: ".com.ng" },
        ])
      }) as unknown as typeof fetch,
      now: () => clock,
      pricingTtlMs: 1000,
      username: "owner@example.com",
    })

    expect(
      (await provider.getTldPricing()).get("com.ng")?.registration,
    ).toEqual({
      amountMinor: 300_000,
      currencyCode: "NGN",
    })
    clock = 5000
    price = "3500.00"
    slow = true
    const stale = await provider.getTldPricing()
    expect(stale.get("com.ng")?.registration.amountMinor).toBe(300_000)
    release()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(
      (await provider.getTldPricing()).get("com.ng")?.registration.amountMinor,
    ).toBe(350_000)
  })
})

describe("GO54 getDomain", () => {
  test("reads GO54's 409 'not found in reseller account' as not ours yet", async () => {
    const provider = new Go54DomainProvider({
      apiKey: "secret",
      baseUrl: "https://go54.test",
      fetch: (async () =>
        Response.json(
          { error: "Provided domain has not been found in reseller account" },
          { status: 409 },
        )) as unknown as typeof fetch,
      username: "owner@example.com",
    })
    await expect(provider.getDomain("acme.com.ng")).resolves.toMatchObject({
      providerDomainId: null,
      status: "not_found",
    })
  })
})
