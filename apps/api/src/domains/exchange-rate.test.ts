import { expect, test } from "bun:test"
import type { DomainAvailability } from "@ewatrade/domains"
import { retailPriceForAvailability } from "./domain-search"
import { createRateReader, domainPricing, quoteExpiry } from "./exchange-rate"

const env = {
  OVERSIGHT_FX_ORIGIN: "https://oversight.example",
  OVERSIGHT_FX_READ_KEY: "x".repeat(32),
}
const ttl = 604800000
const live = {
  pair: "USD/NGN",
  revision: 1,
  status: "active",
  rate: "1500.75",
  updatedAt: new Date(0).toISOString(),
  expiresAt: new Date(ttl).toISOString(),
}
const item: DomainAvailability = {
  domain: "test.com",
  provider: "OPENPROVIDER",
  available: true,
  isPremium: false,
  registrationPrice: { amountMinor: 1000, currencyCode: "USD" },
  renewalPrice: null,
}

test("coalesces server calls and never extends the seven-day window", async () => {
  let now = ttl - 1000
  let calls = 0
  const read = createRateReader(
    env,
    async (url, init) => {
      calls++
      expect(String(url)).toBe(
        "https://oversight.example/api/exchange-rates/v1/usd-ngn",
      )
      expect(new Headers(init?.headers).get("x-project-id")).toBe("ewatrade")
      return Response.json(live)
    },
    () => now,
  )
  const data = await Promise.all([read(), read(), read()])
  expect(calls).toBe(1)
  expect(data[0]?.rate).toBe("1500.75")
  const pricing = await domainPricing([item], read)
  expect(retailPriceForAvailability(item, pricing.env)?.exchangeRate).toBe(
    "1500.75",
  )
  expect(quoteExpiry(15, pricing.rateExpiresAt, now).getTime()).toBe(ttl)
  expect(quoteExpiry(15, undefined, now).getTime()).toBe(now + 900000)
  now = ttl
  expect(await read()).toBeNull()
  expect(
    retailPriceForAvailability(item, (await domainPricing([item], read)).env),
  ).toBeNull()
  expect(calls).toBe(2)
})
test("rejects missing, invalid, future, suspended and extended snapshots", async () => {
  for (const patch of [
    { rate: null },
    { status: "suspended" },
    { pair: "USD/EUR" },
    { rate: "0" },
    { rate: "1e5" },
    {
      updatedAt: new Date(10).toISOString(),
      expiresAt: new Date(ttl + 10).toISOString(),
    },
    { expiresAt: new Date(ttl + 1).toISOString() },
  ]) {
    expect(
      await createRateReader(
        env,
        async () => Response.json({ ...live, ...patch }),
        () => 5,
      )(),
    ).toBeNull()
  }
})
test("unconfigured or failed authority cannot price USD, NGN is independent", async () => {
  let calls = 0
  const request = async () => {
    calls++
    return new Response(null, { status: 401 })
  }
  expect(await createRateReader({}, request)()).toBeNull()
  const ngn = {
    ...item,
    registrationPrice: { amountMinor: 1000, currencyCode: "NGN" },
  }
  const read = createRateReader(env, request)
  const local = await domainPricing([ngn], read)
  expect(
    retailPriceForAvailability(ngn, local.env)?.registration.currencyCode,
  ).toBe("NGN")
  expect(calls).toBe(0)
  expect(await read()).toBeNull()
  expect(await read()).toBeNull()
  expect(calls).toBe(1)
})
