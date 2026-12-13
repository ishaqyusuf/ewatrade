import type { DomainAvailability } from "@ewatrade/domains"
import { z } from "zod"

type Env = Record<string, string | undefined>
const sevenDays = 7 * 24 * 60 * 60 * 1000
const snapshot = z.object({
  pair: z.literal("USD/NGN"),
  status: z.literal("active"),
  rate: z
    .string()
    .regex(/^[0-9]{1,7}(?:\.[0-9]{1,6})?$/)
    .refine((v) => Number(v) > 0),
  updatedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
  revision: z.number().int().positive(),
})
type Rate = { rate: string; expiresAt: number }

// Private to this server process. Coalesce concurrent reads across stores.
// The provider's timestamp, never time of retrieval, starts the seven days.
export function createRateReader(
  env: Env,
  request: (url: URL, init: RequestInit) => Promise<Response> = fetch,
  clock = Date.now,
) {
  let cache: { value: Rate | null; until: number } | undefined
  let pending: Promise<Rate | null> | undefined
  async function read() {
    const key = env.OVERSIGHT_FX_READ_KEY?.trim()
    const origin = env.OVERSIGHT_FX_ORIGIN?.trim()
    if (!origin || !key || key.length < 32) return null
    const url = new URL("/api/exchange-rates/v1/usd-ngn", origin)
    if (
      url.protocol !== "https:" &&
      !(
        env.APP_ENV === "local" &&
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname)
      )
    )
      return null
    const response = await request(url, {
      headers: { authorization: `Bearer ${key}`, "x-project-id": "ewatrade" },
      signal: AbortSignal.timeout(1800),
      redirect: "error",
      cache: "no-store",
    })
    if (!response.ok) return null
    const data = snapshot.parse(await response.json())
    const start = Date.parse(data.updatedAt)
    const expiresAt = Date.parse(data.expiresAt)
    if (
      start > clock() ||
      expiresAt !== start + sevenDays ||
      expiresAt <= clock()
    )
      return null
    return { rate: data.rate, expiresAt }
  }
  return async () => {
    if (cache && clock() < cache.until) return cache.value
    pending ??= read()
      .catch(() => null)
      .then((value) => {
        cache = {
          value,
          until: value
            ? Math.min(clock() + 60000, value.expiresAt)
            : clock() + 15000,
        }
        return value
      })
      .finally(() => {
        pending = undefined
      })
    const rate = await pending
    return rate && clock() < rate.expiresAt ? rate : null
  }
}

const currentRate = createRateReader(process.env)
export async function domainPricing(
  items: DomainAvailability[],
  read = currentRate,
) {
  const needsUsd = items.some(
    (item) =>
      item.available &&
      [item.registrationPrice, item.renewalPrice].some(
        (price) => price?.currencyCode.toUpperCase() === "USD",
      ),
  )
  const fx = needsUsd ? await read() : null
  // Only pricing inputs cross this boundary. Never fall back to an undated USD rate.
  const env: Env = {
    DOMAIN_PRICE_MARKUP_BPS: process.env.DOMAIN_PRICE_MARKUP_BPS,
    DOMAIN_FIXED_FEE_MINOR: process.env.DOMAIN_FIXED_FEE_MINOR,
    DOMAIN_USD_NGN_RATE: fx?.rate,
  }
  for (const item of items)
    for (const price of [item.registrationPrice, item.renewalPrice]) {
      const currency = price?.currencyCode.toUpperCase()
      if (currency && currency !== "USD" && currency !== "NGN") {
        const key = `DOMAIN_${currency}_NGN_RATE`
        env[key] = process.env[key]
      }
    }
  return { env, rateExpiresAt: fx?.expiresAt }
}

export function quoteExpiry(
  minutes: number,
  rateExpiresAt?: number,
  now = Date.now(),
) {
  return new Date(
    Math.min(now + minutes * 60000, rateExpiresAt ?? Number.POSITIVE_INFINITY),
  )
}
