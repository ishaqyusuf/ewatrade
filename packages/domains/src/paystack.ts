import { createHmac, timingSafeEqual } from "node:crypto"

type Fetch = typeof fetch

// Dedicated mode is the default. Shared mode uses the existing merchant's
// authenticated billing endpoint. Jobs only receive a scoped domain refund key.
export function sharedDomainPaystack(
  env: Record<string, string | undefined> = process.env,
) {
  return env.DOMAIN_PAYSTACK_MODE === "shared"
}

export function domainPaystackKey(
  env: Record<string, string | undefined> = process.env,
): string | null {
  if (sharedDomainPaystack(env)) {
    const key = (
      env.PAYSTACK_SUBSCRIPTION_SECRET_KEY ?? env.DOMAIN_PAYSTACK_SECRET_KEY
    )?.trim()
    if (
      !key ||
      key === env.PAYSTACK_SECRET_KEY?.trim() ||
      key === env.PAYSTACK_SUBSCRIPTION_WEBHOOK_SECRET?.trim()
    )
      return null
    if (env.APP_ENV === "production" && env.NODE_ENV === "production")
      return /^(sk|rk)_live_[a-zA-Z0-9]+$/.test(key) ? key : null
    if (
      env.NODE_ENV !== "production" &&
      (env.APP_ENV === "dev" ||
        env.APP_ENV === "local" ||
        (!env.APP_ENV && env.NODE_ENV === "test"))
    )
      return /^(sk|rk)_test_[a-zA-Z0-9]+$/.test(key) ? key : null
    return null
  }
  if (env.DOMAIN_PAYSTACK_MODE && env.DOMAIN_PAYSTACK_MODE !== "dedicated")
    return null
  const key = env.DOMAIN_PAYSTACK_SECRET_KEY?.trim()
  if (
    !key ||
    key === env.PAYSTACK_SECRET_KEY?.trim() ||
    key === env.PAYSTACK_SUBSCRIPTION_SECRET_KEY?.trim() ||
    key === env.PAYSTACK_SUBSCRIPTION_WEBHOOK_SECRET?.trim()
  )
    return null
  if (env.APP_ENV === "production" && env.NODE_ENV === "production")
    return /^sk_live_[a-zA-Z0-9]+$/.test(key) ? key : null
  if (
    env.NODE_ENV !== "production" &&
    (env.APP_ENV === "local" ||
      env.APP_ENV === "dev" ||
      (!env.APP_ENV && env.NODE_ENV === "test"))
  )
    return /^sk_test_[a-zA-Z0-9]+$/.test(key) ? key : null
  return null
}

export type PaystackCheckout = {
  accessCode: string
  authorizationUrl: string
  reference: string
}

export class PaystackClient {
  readonly #fetch: Fetch
  readonly #secretKey: string

  constructor(params: { fetch?: Fetch; secretKey: string }) {
    this.#fetch = params.fetch ?? fetch
    this.#secretKey = params.secretKey
  }

  async initializeTransaction(params: {
    amountMinor: number
    callbackUrl: string
    currencyCode: string
    email: string
    metadata: Record<string, unknown>
    reference: string
  }): Promise<PaystackCheckout> {
    const response = await this.#fetch(
      "https://api.paystack.co/transaction/initialize",
      {
        body: JSON.stringify({
          amount: params.amountMinor,
          callback_url: params.callbackUrl,
          currency: params.currencyCode,
          email: params.email,
          metadata: params.metadata,
          reference: params.reference,
        }),
        headers: {
          Authorization: `Bearer ${this.#secretKey}`,
          "Content-Type": "application/json",
        },
        method: "POST",
        redirect: "error",
      },
    )
    const payload = (await response.json().catch(() => ({}))) as {
      data?: {
        access_code?: string
        authorization_url?: string
        reference?: string
      }
      message?: string
      status?: boolean
    }

    if (!response.ok || payload.status !== true || !payload.data) {
      throw new Error(
        payload.message ??
          `Paystack initialization failed (${response.status}).`,
      )
    }

    const accessCode = payload.data.access_code
    const authorizationUrl = payload.data.authorization_url
    const reference = payload.data.reference

    if (!accessCode || !authorizationUrl || !reference) {
      throw new Error("Paystack returned an incomplete checkout session.")
    }

    if (reference !== params.reference)
      throw new Error("Paystack returned a different checkout reference.")
    return { accessCode, authorizationUrl, reference }
  }

  async refundTransaction(params: {
    amountMinor: number
    currencyCode: string
    reference: string
  }) {
    const response = await this.#fetch("https://api.paystack.co/refund", {
      body: JSON.stringify({
        amount: params.amountMinor,
        currency: params.currencyCode,
        // Exactly one full refund per domain order. Preserve the same
        // provider reference if a worker loses the response and retries.
        reference: `refund_${params.reference}`,
        transaction: params.reference,
      }),
      headers: {
        Authorization: `Bearer ${this.#secretKey}`,
        "Content-Type": "application/json",
      },
      method: "POST",
      redirect: "error",
    })
    const payload = (await response.json().catch(() => ({}))) as {
      data?: { id?: number; status?: string }
      message?: string
      status?: boolean
    }

    if (!response.ok || payload.status !== true) {
      throw new Error(
        payload.message ?? `Paystack refund failed (${response.status}).`,
      )
    }

    return {
      providerRefundId: payload.data?.id?.toString() ?? null,
      status: payload.data?.status ?? "pending",
    }
  }
}

export function verifyPaystackSignature(params: {
  body: string
  secretKey: string
  signature: string | null
}) {
  if (!params.signature) {
    return false
  }

  const expected = createHmac("sha512", params.secretKey)
    .update(params.body)
    .digest("hex")
  const expectedBuffer = Buffer.from(expected)
  const receivedBuffer = Buffer.from(params.signature)

  return (
    expectedBuffer.length === receivedBuffer.length &&
    timingSafeEqual(expectedBuffer, receivedBuffer)
  )
}

export function parsePaystackRefundEvent(value: unknown) {
  if (!value || typeof value !== "object") return null
  const eventPayload = value as Record<string, unknown>
  const event = String(eventPayload.event ?? "")
  if (!event.startsWith("refund.")) return null

  const data =
    eventPayload.data && typeof eventPayload.data === "object"
      ? (eventPayload.data as Record<string, unknown>)
      : {}
  const transaction =
    data.transaction && typeof data.transaction === "object"
      ? (data.transaction as Record<string, unknown>)
      : {}
  const paymentReference = String(
    data.transaction_reference ?? transaction.reference ?? "",
  ).trim()

  if (!paymentReference) return null

  const refundReference = String(data.refund_reference ?? data.id ?? "").trim()
  const status = String(data.status ?? event.slice("refund.".length))
    .trim()
    .toLowerCase()

  return {
    event,
    paymentReference,
    providerEventId: `${event}:${refundReference || paymentReference}`,
    status,
  }
}
