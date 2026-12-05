import { describe, expect, test } from "bun:test"

import type { DomainSearchCheckOutcome } from "@ewatrade/domain-search/client"
import type { DomainAvailability } from "@ewatrade/domains"

import {
  type DomainSearchCheck,
  checkSingleDomain,
  parseDomainQuery,
  searchDomains,
  suggestionCandidates,
} from "./domain-search"

const ENV = {
  DOMAIN_FIXED_FEE_MINOR: "100000",
  DOMAIN_PRICE_MARKUP_BPS: "2000",
  DOMAIN_USD_NGN_RATE: "1600",
}

function availability(
  domain: string,
  overrides: Partial<DomainAvailability> = {},
): DomainAvailability {
  return {
    available: true,
    domain,
    isPremium: false,
    provider: domain.endsWith(".com.ng") ? "GO54" : "OPENPROVIDER",
    registrationPrice: domain.endsWith(".com.ng")
      ? { amountMinor: 500_000, currencyCode: "NGN" }
      : { amountMinor: 1_000, currencyCode: "USD" },
    renewalPrice: domain.endsWith(".com.ng")
      ? { amountMinor: 600_000, currencyCode: "NGN" }
      : null,
    ...overrides,
  }
}

/** Fake search client: answers from a table, records every request. */
function fakeClient(
  table: Record<string, Partial<DomainAvailability> | "error">,
  options: { offline?: boolean } = {},
) {
  const calls: string[][] = []
  const client: DomainSearchCheck = {
    async check(domains): Promise<DomainSearchCheckOutcome> {
      calls.push(domains)
      if (options.offline) return { reason: "timeout", status: "offline" }
      return {
        checkedAt: "2026-12-05T08:00:00.000Z",
        results: domains.map((domain) =>
          table[domain] === "error"
            ? { domain, error: { code: "provider_error", message: "x" } }
            : availability(domain, {
                available: false,
                ...(table[domain] as Partial<DomainAvailability>),
              }),
        ),
        status: "ok",
      }
    },
  }
  return { calls, client }
}

describe("parseDomainQuery", () => {
  test.each([
    ["acme", "com.ng", ["acme.com.ng", "acme.com"]],
    ["acme", "com", ["acme.com", "acme.com.ng"]],
    ["ACME.com", "com.ng", ["acme.com", "acme.com.ng"]],
    ["https://www.acme.com.ng/shop?x=1", "com", ["acme.com.ng", "acme.com"]],
    [
      "www.acme-stores.com.",
      "com.ng",
      ["acme-stores.com", "acme-stores.com.ng"],
    ],
  ] as const)("%s (%s)", (query, tld, domains) => {
    const parsed = parseDomainQuery(query, tld)
    expect(parsed).toMatchObject({ domains, status: "ok" })
  })

  test.each(["", "   ", "acme.net", "-acme", "a b", "acme..com"])(
    "rejects %p",
    (query) => {
      expect(parseDomainQuery(query, "com.ng").status).toBe("invalid")
    },
  )
})

describe("searchDomains", () => {
  test("offline service answers offline for the chosen domain", async () => {
    const { client } = fakeClient({}, { offline: true })
    expect(
      await searchDomains(client, { query: "acme", tld: "com.ng" }, ENV),
    ).toEqual({ domain: "acme.com.ng", status: "offline" })
  })

  test("a provider error on the chosen name is offline, not taken", async () => {
    const { client } = fakeClient({ "acme.com.ng": "error" })
    expect(
      (await searchDomains(client, { query: "acme", tld: "com.ng" }, ENV))
        .status,
    ).toBe("offline")
  })

  test("invalid query never reaches the service", async () => {
    const { calls, client } = fakeClient({})
    const result = await searchDomains(
      client,
      { query: "acme.net", tld: "com" },
      ENV,
    )
    expect(result.status).toBe("invalid")
    expect(calls).toHaveLength(0)
  })

  test("available: both endings in one request with retail NGN prices", async () => {
    const { calls, client } = fakeClient({
      "acme.com": { available: true },
      "acme.com.ng": { available: true },
    })
    const result = await searchDomains(
      client,
      { query: "acme", tld: "com.ng" },
      ENV,
    )
    expect(calls).toEqual([["acme.com.ng", "acme.com"]])
    if (result.status !== "ok") throw new Error(result.status)
    expect(result.name).toBe("acme")
    expect(result.suggestions).toEqual([])
    expect(result.results).toEqual([
      {
        available: true,
        domain: "acme.com.ng",
        isPremium: false,
        // 500,000 + 20% + 100,000 fixed fee
        price: { amountMinor: 700_000, currencyCode: "NGN" },
        purchasable: true,
        renewal: { amountMinor: 820_000, currencyCode: "NGN" },
        tld: "com.ng",
      },
      {
        available: true,
        domain: "acme.com",
        isPremium: false,
        // 1,000 USD minor × 1600 = 1,600,000 + 20% + 100,000
        price: { amountMinor: 2_020_000, currencyCode: "NGN" },
        purchasable: true,
        renewal: null,
        tld: "com",
      },
    ])
  })

  test("taken: returns available suggestions on the chosen ending", async () => {
    const { calls, client } = fakeClient({
      "acmehq.com.ng": { available: true },
      "acmeng.com.ng": { available: true, isPremium: true },
      "getacme.com.ng": { available: true },
      "acmestore.com.ng": { available: true },
      "shopacme.com.ng": { available: true },
    })
    const result = await searchDomains(
      client,
      { query: "acme", tld: "com.ng" },
      ENV,
    )
    if (result.status !== "ok") throw new Error(result.status)
    expect(result.results[0]).toMatchObject({
      available: false,
      price: null,
      purchasable: false,
    })
    expect(calls[1]).toEqual(suggestionCandidates("acme", "com.ng"))
    // Premium suggestions are left out; at most three are returned.
    expect(result.suggestions.map((item) => item.domain)).toEqual([
      "acmehq.com.ng",
      "getacme.com.ng",
      "acmestore.com.ng",
    ])
  })

  test("premium is shown but not purchasable", async () => {
    const { client } = fakeClient({
      "acme.com": { available: true, isPremium: true },
      "acme.com.ng": { available: true },
    })
    const result = await searchDomains(
      client,
      { query: "acme.com", tld: "com.ng" },
      ENV,
    )
    if (result.status !== "ok") throw new Error(result.status)
    expect(result.results[0]).toMatchObject({
      available: true,
      domain: "acme.com",
      isPremium: true,
      purchasable: false,
    })
  })

  test("a missing exchange rate shows the name but does not sell it", async () => {
    const { client } = fakeClient({ "acme.com": { available: true } })
    const result = await searchDomains(
      client,
      { query: "acme", tld: "com" },
      { ...ENV, DOMAIN_USD_NGN_RATE: undefined },
    )
    if (result.status !== "ok") throw new Error(result.status)
    expect(result.results[0]).toMatchObject({
      available: true,
      price: null,
      purchasable: false,
    })
  })
})

describe("checkSingleDomain", () => {
  test("offline and thrown client errors are offline", async () => {
    expect(
      await checkSingleDomain(
        fakeClient({}, { offline: true }).client,
        "a.com",
      ),
    ).toEqual({ status: "offline" })
    expect(
      await checkSingleDomain(
        {
          check: async () => {
            throw new Error("boom")
          },
        },
        "a.com",
      ),
    ).toEqual({ status: "offline" })
  })
})
