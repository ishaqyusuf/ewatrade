import { createHmac } from "node:crypto"

import type { DomainAvailabilityChecker } from "./availability"
import { normalizeDomainName } from "./domain-name"
import { normalizeProviderDomainStatus } from "./provider-status"
import {
  type DomainAvailability,
  type DomainMoney,
  type DomainProvider,
  DomainProviderError,
  type DomainRegistrant,
  type DomainRegistrationRequest,
} from "./types"

const DEFAULT_BASE_URL =
  "https://www.whogohost.com/host/modules/addons/DomainsReseller/api/index.php"

type Fetch = typeof fetch

type Go54Config = {
  apiKey: string
  /**
   * Answers "is it free?". GO54's `/domains/lookup` is refused outside WHMCS
   * ("Action is not allowed"), so production passes the DNS → RDAP → Dynadot
   * checker; without one, the old lookup is used.
   */
  availability?: DomainAvailabilityChecker
  baseUrl?: string
  fetch?: Fetch
  now?: () => number
  /** How long `/tlds/pricing` is reused. Default 1 hour. */
  pricingTtlMs?: number
  username: string
}

export type Go54TldPrice = {
  registration: DomainMoney
  renewal: DomainMoney | null
}

function nairaMinor(value: unknown) {
  const amount = Number.parseFloat(String(value ?? ""))
  return Number.isFinite(amount) ? Math.round(amount * 100) : null
}

function hourStamp(date = new Date()) {
  const year = date.getUTCFullYear().toString().slice(-2)
  const month = (date.getUTCMonth() + 1).toString().padStart(2, "0")
  const day = date.getUTCDate().toString().padStart(2, "0")
  const hour = date.getUTCHours().toString().padStart(2, "0")
  return `${year}-${month}-${day} ${hour}`
}

export function createGo54Token(params: {
  apiKey: string
  date?: Date
  username: string
}) {
  // PHP `hash_hmac("sha256", $apiKey, "$email:" . gmdate("y-m-d H"))`:
  // PHP's argument order is (algo, data, key), so the API key is the
  // message and "email:hour" is the HMAC secret.
  const digest = createHmac(
    "sha256",
    `${params.username}:${hourStamp(params.date)}`,
  )
    .update(params.apiKey)
    .digest("hex")
  return Buffer.from(digest, "utf8").toString("base64")
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {}
}

function readMoney(
  value: unknown,
  fallbackCurrency = "NGN",
): DomainMoney | null {
  const record = asRecord(value)
  const rawAmount =
    record.price ?? record.register ?? record.amount ?? record.cost
  const amount = Number(rawAmount)

  if (!Number.isFinite(amount)) {
    return null
  }

  return {
    amountMinor: Math.round(amount * 100),
    currencyCode: String(record.currency ?? fallbackCurrency).toUpperCase(),
  }
}

function appendContact(
  body: URLSearchParams,
  contact: string,
  registrant: DomainRegistrant,
) {
  const prefix = `contacts[${contact}]`
  body.set(`${prefix}[firstname]`, registrant.firstName)
  body.set(`${prefix}[lastname]`, registrant.lastName)
  body.set(
    `${prefix}[fullname]`,
    `${registrant.firstName} ${registrant.lastName}`.trim(),
  )
  body.set(`${prefix}[companyname]`, registrant.companyName ?? "")
  body.set(`${prefix}[email]`, registrant.email)
  body.set(`${prefix}[address1]`, registrant.addressLine1)
  body.set(`${prefix}[address2]`, registrant.addressLine2 ?? "")
  body.set(`${prefix}[city]`, registrant.city)
  body.set(`${prefix}[state]`, registrant.region)
  body.set(`${prefix}[zipcode]`, registrant.postalCode ?? "")
  body.set(`${prefix}[country]`, registrant.countryCode)
  body.set(`${prefix}[phonenumber]`, formatGo54Phone(registrant))
}

function formatGo54Phone(registrant: DomainRegistrant) {
  const countryCode = registrant.phoneCountryCode.replace(/^\+/, "")
  const subscriber = registrant.phoneNumber.replace(/^0+/, "")
  return `+${countryCode}.${subscriber}`
}

function responseData(payload: Record<string, unknown>) {
  return asRecord(payload.data ?? payload.result ?? payload)
}

function assertSuccessfulPayload(
  payload: Record<string, unknown>,
  operation: string,
) {
  const data = responseData(payload)
  const rawStatus = String(
    data.status ?? payload.status ?? data.result ?? payload.result ?? "",
  )
  const status = normalizeProviderDomainStatus("GO54", rawStatus)
  const explicitFailure =
    data.success === false ||
    payload.success === false ||
    status === "failed" ||
    rawStatus.toLowerCase() === "error"

  if (explicitFailure) {
    throw new DomainProviderError({
      code: `GO54_${operation.toUpperCase()}_FAILED`,
      message: String(
        data.message ??
          payload.message ??
          data.error ??
          payload.error ??
          `GO54 ${operation} failed.`,
      ),
      provider: "GO54",
    })
  }

  return { data, rawStatus, status }
}

function readDate(data: Record<string, unknown>) {
  const raw =
    data.expiryDate ??
    data.expirydate ??
    data.expirationDate ??
    data.expiration_date
  if (!raw) return null
  const parsed = new Date(String(raw))
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export class Go54DomainProvider implements DomainProvider {
  readonly #apiKey: string
  readonly #availability: DomainAvailabilityChecker | null
  readonly #baseUrl: string
  readonly #fetch: Fetch
  readonly #now: () => number
  readonly #pricingTtlMs: number
  readonly #username: string
  #lastPricing: Promise<Map<string, Go54TldPrice>> | null = null
  #pricing: {
    expiresAt: number
    value: Promise<Map<string, Go54TldPrice>>
  } | null = null

  constructor(config: Go54Config) {
    this.#apiKey = config.apiKey
    this.#availability = config.availability ?? null
    this.#baseUrl = config.baseUrl?.trim() || DEFAULT_BASE_URL
    this.#fetch = config.fetch ?? fetch
    this.#now = config.now ?? Date.now
    this.#pricingTtlMs = config.pricingTtlMs ?? 60 * 60_000
    this.#username = config.username
  }

  /**
   * NGN wholesale prices by TLD (`com.ng`), from `GET /tlds/pricing`. Cached
   * for `pricingTtlMs`; once loaded, an expired copy is still served while a
   * refresh runs, so a search never waits on GO54 (its first call takes ~2.5 s).
   */
  async getTldPricing(): Promise<Map<string, Go54TldPrice>> {
    const cached = this.#pricing
    if (cached && cached.expiresAt > this.#now()) {
      return this.#lastPricing ?? cached.value
    }
    const fresh = this.#loadTldPricing()
    this.#pricing = {
      expiresAt: this.#now() + this.#pricingTtlMs,
      value: fresh,
    }
    fresh.then(
      () => {
        this.#lastPricing = fresh
      },
      () => {
        if (this.#pricing?.value === fresh) this.#pricing = null
      },
    )
    return this.#lastPricing ?? fresh
  }

  #loadTldPricing(): Promise<Map<string, Go54TldPrice>> {
    return this.#request("/tlds/pricing", { method: "GET" }).then((payload) => {
      const rows = Array.isArray(payload)
        ? payload
        : Array.isArray(payload.data)
          ? payload.data
          : []
      const prices = new Map<string, Go54TldPrice>()
      for (const item of rows) {
        const row = asRecord(item)
        if (String(row.currencyCode ?? "").toUpperCase() !== "NGN") continue
        const tld = String(row.tld ?? "")
          .replace(/^\./, "")
          .toLowerCase()
        const registration = nairaMinor(row.registrationPrice)
        if (!tld || registration === null || prices.has(tld)) continue
        const renewal = nairaMinor(row.renewalPrice)
        prices.set(tld, {
          registration: { amountMinor: registration, currencyCode: "NGN" },
          renewal:
            renewal === null
              ? null
              : { amountMinor: renewal, currencyCode: "NGN" },
        })
      }
      return prices
    })
  }

  async #request(
    path: string,
    init: RequestInit = {},
  ): Promise<Record<string, unknown>> {
    let response: Response

    try {
      response = await this.#fetch(`${this.#baseUrl}${path}`, {
        ...init,
        headers: {
          Accept: "application/json",
          token: createGo54Token({
            apiKey: this.#apiKey,
            username: this.#username,
          }),
          username: this.#username,
          ...init.headers,
        },
      })
    } catch (cause) {
      throw new DomainProviderError({
        cause,
        code: "GO54_NETWORK_ERROR",
        isUncertain: init.method === "POST",
        message: "GO54 could not be reached.",
        provider: "GO54",
      })
    }

    const payload = asRecord(await response.json().catch(() => ({})))

    if (!response.ok) {
      throw new DomainProviderError({
        code: `GO54_HTTP_${response.status}`,
        isUncertain: response.status >= 500 && init.method === "POST",
        message: String(
          payload.message ?? payload.error ?? "GO54 rejected the request.",
        ),
        provider: "GO54",
        statusCode: response.status,
      })
    }

    return payload
  }

  async checkAvailability(domain: string): Promise<DomainAvailability> {
    const parsed = normalizeDomainName(domain)
    if (this.#availability) {
      const [verdict, pricing] = await Promise.all([
        this.#availability(parsed.normalizedDomain),
        this.getTldPricing(),
      ])
      const price = pricing.get(parsed.tld)
      if (!price) {
        throw new DomainProviderError({
          code: "GO54_PRICE_MISSING",
          message: `GO54 lists no NGN price for .${parsed.tld}.`,
          provider: "GO54",
        })
      }
      return {
        available: verdict.available,
        domain: parsed.normalizedDomain,
        isPremium: verdict.isPremium,
        provider: "GO54",
        registrationPrice: price.registration,
        renewalPrice: price.renewal,
      }
    }
    const body = new URLSearchParams({
      punnyCodeSearchTerm: parsed.label,
      searchTerm: parsed.label,
    })
    body.append("tldsToInclude[]", `.${parsed.tld}`)

    const payload = await this.#request("/domains/lookup", {
      body,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      method: "POST",
    })
    const data = responseData(payload)
    const result = asRecord(
      data[parsed.normalizedDomain] ??
        asRecord(data.results)[parsed.normalizedDomain] ??
        (Array.isArray(data.results) ? data.results[0] : data),
    )
    const registrationPrice = readMoney(
      result.price ?? result.pricing ?? result,
    ) ?? {
      amountMinor: 0,
      currencyCode: "NGN",
    }
    const renewalPrice = readMoney(result.renew ?? result.renewal)
    const status = String(result.status ?? result.available ?? "").toLowerCase()

    return {
      available:
        result.available === true ||
        status === "available" ||
        status === "true",
      domain: parsed.normalizedDomain,
      isPremium: Boolean(result.premium ?? result.isPremium),
      provider: "GO54",
      registrationPrice,
      renewalPrice,
    }
  }

  async registerDomain(request: DomainRegistrationRequest) {
    const body = new URLSearchParams({
      domain: normalizeDomainName(request.domain).normalizedDomain,
      regperiod: request.periodYears.toString(),
    })
    request.nameservers.forEach((nameserver, index) => {
      body.set(`nameservers[ns${index + 1}]`, nameserver)
    })
    for (const contact of ["registrant", "admin", "tech", "billing"] as const) {
      appendContact(body, contact, request.registrant)
    }

    const payload = await this.#request("/order/domains/register", {
      body,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Idempotency-Key": request.idempotencyKey,
      },
      method: "POST",
    })
    const { data, status } = assertSuccessfulPayload(payload, "registration")

    return {
      expiresAt: readDate(data),
      providerCustomerHandle: null,
      providerDomainId:
        String(data.domainId ?? data.id ?? data.orderId ?? "") || null,
      registeredAt: status === "active" ? new Date() : null,
      status:
        status === "active"
          ? ("registered" as const)
          : status === "pending"
            ? ("pending" as const)
            : ("uncertain" as const),
    }
  }

  async renewDomain(params: {
    domain: string
    idempotencyKey: string
    periodYears: number
  }) {
    const body = new URLSearchParams({
      domain: normalizeDomainName(params.domain).normalizedDomain,
      regperiod: params.periodYears.toString(),
    })
    const payload = await this.#request("/order/domains/renew", {
      body,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Idempotency-Key": params.idempotencyKey,
      },
      method: "POST",
    })
    const { data, status } = assertSuccessfulPayload(payload, "renewal")

    return {
      expiresAt: readDate(data),
      providerReference: String(data.orderId ?? data.id ?? "") || null,
      status:
        status === "active" ? ("renewed" as const) : ("uncertain" as const),
    }
  }

  async getDomain(domain: string) {
    const normalizedDomain = normalizeDomainName(domain).normalizedDomain
    let payload: Record<string, unknown>

    try {
      payload = await this.#request(`/domains/${normalizedDomain}/sync`, {
        body: new URLSearchParams({ domain: normalizedDomain }),
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        method: "POST",
      })
    } catch (error) {
      // GO54 answers 409 "Provided domain has not been found in reseller
      // account" for a name we don't hold (seen live 7 Dec 2026); keep 404 too.
      if (
        error instanceof DomainProviderError &&
        (error.statusCode === 404 ||
          (error.statusCode === 409 && /not been found/i.test(error.message)))
      ) {
        return {
          expiresAt: null,
          providerDomainId: null,
          rawStatus: "not_found",
          status: "not_found" as const,
        }
      }
      throw error
    }

    const { data, rawStatus, status } = assertSuccessfulPayload(payload, "sync")

    return {
      expiresAt: readDate(data),
      providerDomainId: String(data.id ?? data.domainId ?? "") || null,
      rawStatus,
      status,
    }
  }

  async getAuthCode(domain: string) {
    const normalizedDomain = normalizeDomainName(domain).normalizedDomain
    const payload = await this.#request(`/domains/${normalizedDomain}/eppcode`)
    const { data } = assertSuccessfulPayload(payload, "auth_code")
    const authCode = String(data.eppcode ?? data.authCode ?? "")

    if (!authCode) {
      throw new DomainProviderError({
        code: "GO54_AUTH_CODE_MISSING",
        message: "GO54 did not return a transfer authorization code.",
        provider: "GO54",
      })
    }

    return authCode
  }
}
