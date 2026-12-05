import { describe, expect, test } from "bun:test"
import { createDomainSearchClient } from "./client"
import {
  DOMAIN_SEARCH_SIGNATURE_HEADER,
  DOMAIN_SEARCH_TIMESTAMP_HEADER,
  signDomainSearchRequest,
  verifyDomainSearchSignature,
} from "./contract"

const SECRET = "test-secret"

describe("signing", () => {
  test("a signed request verifies", async () => {
    const headers = await signDomainSearchRequest({
      body: '{"a":1}',
      method: "post",
      now: 1_000_000,
      path: "/v1/check",
      secret: SECRET,
    })
    expect(headers[DOMAIN_SEARCH_SIGNATURE_HEADER]).toMatch(/^[0-9a-f]{64}$/)
    const result = await verifyDomainSearchSignature({
      body: '{"a":1}',
      method: "POST",
      now: 1_000_500,
      path: "/v1/check",
      secret: SECRET,
      signature: headers[DOMAIN_SEARCH_SIGNATURE_HEADER],
      timestamp: headers[DOMAIN_SEARCH_TIMESTAMP_HEADER],
    })
    expect(result).toEqual({ ok: true })
  })

  test("tampered body, path, method or secret is rejected", async () => {
    const headers = await signDomainSearchRequest({
      body: "x",
      method: "POST",
      now: 1,
      path: "/v1/check",
      secret: SECRET,
    })
    const base = {
      body: "x",
      method: "POST",
      now: 1,
      path: "/v1/check",
      secret: SECRET,
      signature: headers[DOMAIN_SEARCH_SIGNATURE_HEADER],
      timestamp: headers[DOMAIN_SEARCH_TIMESTAMP_HEADER],
    }
    for (const change of [
      { body: "y" },
      { path: "/v1/health" },
      { method: "GET" },
      { secret: "other" },
    ]) {
      expect(await verifyDomainSearchSignature({ ...base, ...change })).toEqual(
        { ok: false, reason: "mismatch" },
      )
    }
  })

  test("skew over 60 s is rejected, in both directions", async () => {
    const headers = await signDomainSearchRequest({
      body: "",
      method: "GET",
      now: 100_000,
      path: "/v1/health",
      secret: SECRET,
    })
    const base = {
      body: "",
      method: "GET",
      path: "/v1/health",
      secret: SECRET,
      signature: headers[DOMAIN_SEARCH_SIGNATURE_HEADER],
      timestamp: headers[DOMAIN_SEARCH_TIMESTAMP_HEADER],
    }
    expect(
      await verifyDomainSearchSignature({ ...base, now: 160_000 }),
    ).toEqual({ ok: true })
    expect(
      await verifyDomainSearchSignature({ ...base, now: 160_001 }),
    ).toEqual({ ok: false, reason: "skew" })
    expect(await verifyDomainSearchSignature({ ...base, now: 39_999 })).toEqual(
      { ok: false, reason: "skew" },
    )
  })

  test("missing headers are rejected", async () => {
    expect(
      await verifyDomainSearchSignature({
        body: "",
        method: "GET",
        path: "/v1/health",
        secret: SECRET,
        signature: null,
        timestamp: "1",
      }),
    ).toEqual({ ok: false, reason: "missing" })
  })
})

type Call = { headers: Record<string, string>; init: RequestInit; url: string }

function fakeFetch(respond: (call: Call) => Response | Promise<Response>): {
  calls: Call[]
  fetch: typeof fetch
} {
  const calls: Call[] = []
  const fn = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const call = {
      headers: init.headers as Record<string, string>,
      init,
      url: String(input),
    }
    calls.push(call)
    return respond(call)
  }
  return { calls, fetch: fn as unknown as typeof fetch }
}

const availability = {
  available: true,
  domain: "shop.com.ng",
  isPremium: false,
  provider: "GO54",
  registrationPrice: { amountMinor: 1_500_00, currencyCode: "NGN" },
  renewalPrice: null,
}

function echoCheck(call: Call) {
  const body = JSON.parse(String(call.init.body))
  return Response.json({
    checkedAt: "2026-12-05T00:00:00.000Z",
    requestId: body.requestId,
    results: [availability],
  })
}

describe("createDomainSearchClient", () => {
  test("check sends a signed request the server can verify", async () => {
    const { calls, fetch } = fakeFetch(echoCheck)
    const client = createDomainSearchClient({
      baseUrl: "https://search.example.test/",
      fetch,
      secret: SECRET,
    })
    const outcome = await client.check(["shop.com.ng"])
    expect(outcome).toEqual({
      checkedAt: "2026-12-05T00:00:00.000Z",
      results: [availability],
      status: "ok",
    } as never)
    const call = calls[0] as Call
    expect(call.url).toBe("https://search.example.test/v1/check")
    const verified = await verifyDomainSearchSignature({
      body: String(call.init.body),
      method: "POST",
      path: "/v1/check",
      secret: SECRET,
      signature: call.headers[DOMAIN_SEARCH_SIGNATURE_HEADER],
      timestamp: call.headers[DOMAIN_SEARCH_TIMESTAMP_HEADER],
    })
    expect(verified).toEqual({ ok: true })
  })

  test("unconfigured when url or secret is missing, without fetching", async () => {
    const { calls, fetch } = fakeFetch(echoCheck)
    for (const options of [
      { baseUrl: "", secret: SECRET },
      { baseUrl: "https://x.test", secret: " " },
      { baseUrl: undefined, secret: undefined },
    ]) {
      const client = createDomainSearchClient({ ...options, fetch })
      expect(await client.check(["a.com"])).toEqual({
        reason: "unconfigured",
        status: "offline",
      })
      expect(await client.health()).toEqual({
        reason: "unconfigured",
        status: "offline",
      })
    }
    expect(calls).toHaveLength(0)
  })

  test("timeout", async () => {
    const { fetch } = fakeFetch(
      (call) =>
        new Promise<Response>((_, reject) => {
          call.init.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          )
        }),
    )
    const client = createDomainSearchClient({
      baseUrl: "https://x.test",
      fetch,
      secret: SECRET,
      timeoutMs: 20,
    })
    expect(await client.check(["a.com"])).toEqual({
      reason: "timeout",
      status: "offline",
    })
  })

  test("unreachable", async () => {
    const { fetch } = fakeFetch(() => {
      throw new TypeError("fetch failed")
    })
    const client = createDomainSearchClient({
      baseUrl: "https://x.test",
      fetch,
      secret: SECRET,
    })
    expect(await client.check(["a.com"])).toEqual({
      reason: "unreachable",
      status: "offline",
    })
  })

  test("unauthorized", async () => {
    const { fetch } = fakeFetch(() => new Response("no", { status: 401 }))
    const client = createDomainSearchClient({
      baseUrl: "https://x.test",
      fetch,
      secret: SECRET,
    })
    expect(await client.health()).toEqual({
      reason: "unauthorized",
      status: "offline",
    })
  })

  test("bad_response for 5xx, non-JSON and wrong shape", async () => {
    const responses = [
      () => new Response("boom", { status: 502 }),
      () => new Response("<html>", { status: 200 }),
      () => Response.json({ requestId: "someone-else", results: [] }),
      (call: Call) => {
        const body = JSON.parse(String(call.init.body))
        return Response.json({
          checkedAt: "x",
          requestId: body.requestId,
          results: [{ nope: true }],
        })
      },
    ]
    for (const respond of responses) {
      const { fetch } = fakeFetch(respond)
      const client = createDomainSearchClient({
        baseUrl: "https://x.test",
        fetch,
        secret: SECRET,
      })
      expect(await client.check(["a.com"])).toEqual({
        reason: "bad_response",
        status: "offline",
      })
    }
  })

  test("offline is remembered for ~30 s, then retried; success clears it", async () => {
    let clock = 0
    let down = true
    const { calls, fetch } = fakeFetch((call) => {
      if (down) throw new TypeError("fetch failed")
      return echoCheck(call)
    })
    const client = createDomainSearchClient({
      baseUrl: "https://x.test",
      fetch,
      now: () => clock,
      secret: SECRET,
    })
    expect((await client.check(["a.com"])).status).toBe("offline")
    clock = 29_999
    expect(await client.check(["a.com"])).toEqual({
      reason: "unreachable",
      status: "offline",
    })
    expect(await client.health()).toEqual({
      reason: "unreachable",
      status: "offline",
    })
    expect(calls).toHaveLength(1)
    clock = 30_000
    down = false
    expect((await client.check(["a.com"])).status).toBe("ok")
    expect(calls).toHaveLength(2)
  })

  test("a 400 is reported but not remembered", async () => {
    let status = 400
    const { calls, fetch } = fakeFetch((call) =>
      status === 400 ? new Response("bad", { status }) : echoCheck(call),
    )
    const client = createDomainSearchClient({
      baseUrl: "https://x.test",
      fetch,
      secret: SECRET,
    })
    expect(await client.check(["a.com"])).toEqual({
      reason: "bad_response",
      status: "offline",
    })
    status = 200
    expect((await client.check(["a.com"])).status).toBe("ok")
    expect(calls).toHaveLength(2)
  })

  test("health returns the body with status ok", async () => {
    const { calls, fetch } = fakeFetch(() =>
      Response.json({
        ok: true,
        providers: { GO54: "ready", OPENPROVIDER: "unconfigured" },
        version: "1.0.0",
      }),
    )
    const client = createDomainSearchClient({
      baseUrl: "https://x.test",
      fetch,
      secret: SECRET,
    })
    expect(await client.health()).toEqual({
      ok: true,
      providers: { GO54: "ready", OPENPROVIDER: "unconfigured" },
      status: "ok",
      version: "1.0.0",
    })
    expect(calls[0]?.init.method).toBe("GET")
    expect(calls[0]?.init.body).toBeUndefined()
  })
})
