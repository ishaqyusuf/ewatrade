import { describe, expect, test } from "bun:test"
import type {
  DomainAvailability,
  DomainProvider,
  DomainProviderName,
} from "@ewatrade/domains"
import { createDomainSearchClient } from "./client"
import {
  DOMAIN_SEARCH_PATHS,
  type DomainSearchCheckResponse,
  signDomainSearchRequest,
} from "./contract"
import {
  type DomainSearchHandlerOptions,
  createDomainSearchHandler,
} from "./handler"

const SECRET = "handler-secret"

function availability(domain: string, provider: DomainProviderName) {
  return {
    available: !domain.startsWith("taken"),
    domain,
    isPremium: false,
    provider,
    registrationPrice: { amountMinor: 100_000, currencyCode: "NGN" },
    renewalPrice: { amountMinor: 100_000, currencyCode: "NGN" },
  } satisfies DomainAvailability
}

type FakeProvider = DomainProvider & { calls: string[] }

function fakeProvider(
  name: DomainProviderName,
  behaviour: (domain: string) => Promise<DomainAvailability> = async (d) =>
    availability(d, name),
): FakeProvider {
  const calls: string[] = []
  const unused = async () => {
    throw new Error("not used")
  }
  return {
    calls,
    checkAvailability: async (domain) => {
      calls.push(domain)
      return behaviour(domain)
    },
    getAuthCode: unused,
    getDomain: unused,
    registerDomain: unused,
    renewDomain: unused,
  }
}

function setup(
  providers: Partial<Record<DomainProviderName, FakeProvider>>,
  extra: Partial<DomainSearchHandlerOptions> = {},
) {
  return createDomainSearchHandler({
    getProvider: (name) => {
      const provider = providers[name]
      if (!provider) throw new Error(`${name} unconfigured`)
      return provider
    },
    secret: SECRET,
    version: "test",
    ...extra,
  })
}

async function signed(
  method: "GET" | "POST",
  path: string,
  body = "",
  options: { now?: number; secret?: string; prefix?: string } = {},
) {
  const headers = await signDomainSearchRequest({
    body,
    method,
    now: options.now,
    path,
    secret: options.secret ?? SECRET,
  })
  return new Request(`http://local.test${options.prefix ?? ""}${path}`, {
    body: method === "GET" ? undefined : body,
    headers,
    method,
  })
}

function checkRequest(domains: unknown, requestId = "req-1") {
  return signed(
    "POST",
    DOMAIN_SEARCH_PATHS.check,
    JSON.stringify({ domains, requestId }),
  )
}

describe("auth and validation", () => {
  test("refuses to start without a secret", () => {
    expect(() => createDomainSearchHandler({ secret: " " })).toThrow()
  })

  test("401 on bad signature, missing headers or skew", async () => {
    const handler = setup({})
    const wrong = await signed("GET", DOMAIN_SEARCH_PATHS.health, "", {
      secret: "nope",
    })
    expect((await handler(wrong)).status).toBe(401)
    const stale = await signed("GET", DOMAIN_SEARCH_PATHS.health, "", {
      now: Date.now() - 61_000,
    })
    expect((await handler(stale)).status).toBe(401)
    const bare = new Request(`http://local.test${DOMAIN_SEARCH_PATHS.health}`)
    expect((await handler(bare)).status).toBe(401)
  })

  test("404, 405 and 413", async () => {
    const handler = setup({})
    expect((await handler(await signed("GET", "/v1/nope"))).status).toBe(404)
    expect(
      (await handler(await signed("GET", DOMAIN_SEARCH_PATHS.check))).status,
    ).toBe(405)
    const big = await signed(
      "POST",
      DOMAIN_SEARCH_PATHS.check,
      "x".repeat(9000),
    )
    expect((await handler(big)).status).toBe(413)
  })

  test("400 for 0 or 7 names, other endings and bad JSON", async () => {
    const handler = setup({})
    for (const domains of [
      [],
      ["a.com", "b.com", "c.com", "d.com", "e.com", "f.com", "g.com"],
      ["shop.net"],
      ["-bad.com"],
      "shop.com",
    ]) {
      const response = await handler(await checkRequest(domains))
      expect(response.status).toBe(400)
    }
    const notJson = await signed("POST", DOMAIN_SEARCH_PATHS.check, "{")
    expect((await handler(notJson)).status).toBe(400)
  })

  test("accepts a hosting path prefix", async () => {
    const handler = setup({})
    const request = await signed("GET", DOMAIN_SEARCH_PATHS.health, "", {
      prefix: "/domain-search",
    })
    expect((await handler(request)).status).toBe(200)
  })
})

describe("check", () => {
  test("routes .com.ng to GO54 and .com to OPENPROVIDER, normalizing names", async () => {
    const go54 = fakeProvider("GO54")
    const openprovider = fakeProvider("OPENPROVIDER")
    const handler = setup({ GO54: go54, OPENPROVIDER: openprovider })
    const response = await handler(
      await checkRequest(["Shop.com.ng", "shop.com", "taken.com"]),
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as DomainSearchCheckResponse
    expect(body.requestId).toBe("req-1")
    expect(body.results).toEqual([
      availability("shop.com.ng", "GO54"),
      availability("shop.com", "OPENPROVIDER"),
      availability("taken.com", "OPENPROVIDER"),
    ])
    expect(go54.calls).toEqual(["shop.com.ng"])
    expect(openprovider.calls).toEqual(["shop.com", "taken.com"])
  })

  test("an error entry per failed name; others still answer", async () => {
    const go54 = fakeProvider("GO54", async () => {
      throw new Error("upstream 500 secret detail")
    })
    const handler = setup({ GO54: go54 })
    const body = (await (
      await handler(await checkRequest(["a.com.ng", "a.com"]))
    ).json()) as DomainSearchCheckResponse
    expect(body.results).toEqual([
      {
        domain: "a.com.ng",
        error: {
          code: "provider_error",
          message: "GO54 could not check this name.",
        },
      },
      {
        domain: "a.com",
        error: {
          code: "provider_unconfigured",
          message:
            "OPENPROVIDER credentials are not set on the search service.",
        },
      },
    ])
  })

  test("per-provider timeout", async () => {
    const slow = fakeProvider("OPENPROVIDER", () => new Promise(() => {}))
    const handler = setup({ OPENPROVIDER: slow }, { providerTimeoutMs: 20 })
    const body = (await (
      await handler(await checkRequest(["slow.com"]))
    ).json()) as DomainSearchCheckResponse
    expect(body.results[0]).toMatchObject({
      domain: "slow.com",
      error: { code: "provider_timeout" },
    })
  })

  test("results are cached ~60 s; errors are not", async () => {
    let clock = 1_000_000
    let fail = true
    const provider = fakeProvider("OPENPROVIDER", async (domain) => {
      if (domain === "flaky.com" && fail) throw new Error("x")
      return availability(domain, "OPENPROVIDER")
    })
    const handler = setup({ OPENPROVIDER: provider }, { now: () => clock })
    const run = async () =>
      handler(
        await signed(
          "POST",
          DOMAIN_SEARCH_PATHS.check,
          JSON.stringify({ domains: ["a.com", "flaky.com"], requestId: "r" }),
          { now: clock },
        ),
      )
    await run()
    fail = false
    clock += 59_000
    await run()
    expect(provider.calls).toEqual(["a.com", "flaky.com", "flaky.com"])
    clock += 2_000
    await run()
    expect(provider.calls).toEqual(["a.com", "flaky.com", "flaky.com", "a.com"])
  })

  test("bounded concurrency per provider", async () => {
    let active = 0
    let peak = 0
    const provider = fakeProvider("OPENPROVIDER", async (domain) => {
      active += 1
      peak = Math.max(peak, active)
      await new Promise((resolve) => setTimeout(resolve, 5))
      active -= 1
      return availability(domain, "OPENPROVIDER")
    })
    const handler = setup(
      { OPENPROVIDER: provider },
      { providerConcurrency: 2 },
    )
    await handler(
      await checkRequest([
        "a.com",
        "b.com",
        "c.com",
        "d.com",
        "e.com",
        "f.com",
      ]),
    )
    expect(provider.calls).toHaveLength(6)
    expect(peak).toBe(2)
  })
})

describe("health", () => {
  test("ready, unconfigured, then failing after an error, then ready again", async () => {
    let fail = false
    const go54 = fakeProvider("GO54", async (domain) => {
      if (fail) throw new Error("down")
      return availability(domain, "GO54")
    })
    const handler = setup({ GO54: go54 })
    const health = async () =>
      (await handler(await signed("GET", DOMAIN_SEARCH_PATHS.health))).json()

    expect(await health()).toEqual({
      ok: true,
      providers: { GO54: "ready", OPENPROVIDER: "unconfigured" },
      version: "test",
    })
    fail = true
    await handler(await checkRequest(["x.com.ng"]))
    expect((await health()).providers.GO54).toBe("failing")
    fail = false
    await handler(await checkRequest(["y.com.ng"]))
    expect((await health()).providers.GO54).toBe("ready")
  })
})

describe("client against a real Bun server", () => {
  test("check and health end to end", async () => {
    const handler = setup({ GO54: fakeProvider("GO54") })
    const server = Bun.serve({ fetch: handler, hostname: "127.0.0.1", port: 0 })
    try {
      const client = createDomainSearchClient({
        baseUrl: `http://127.0.0.1:${server.port}`,
        secret: SECRET,
      })
      expect(await client.check(["shop.com.ng"])).toMatchObject({
        results: [availability("shop.com.ng", "GO54")],
        status: "ok",
      })
      expect(await client.health()).toMatchObject({
        providers: { GO54: "ready", OPENPROVIDER: "unconfigured" },
        status: "ok",
      })
      const wrongSecret = createDomainSearchClient({
        baseUrl: `http://127.0.0.1:${server.port}`,
        secret: "other",
      })
      expect(await wrongSecret.health()).toEqual({
        reason: "unauthorized",
        status: "offline",
      })
    } finally {
      server.stop(true)
    }
  })
})
