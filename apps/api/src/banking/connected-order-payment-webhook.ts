import { prisma } from "@ewatrade/db"
import {
  type VerifiedConnectedMonnifyWebhook,
  authenticateConnectedMonnifyWebhook,
  findConnectedMonnifyWebhookPayout,
} from "@ewatrade/db/connected-banking"
import type { OpenAPIHono } from "@hono/zod-openapi"
import { bodyLimit } from "hono/body-limit"
import { z } from "zod"
import { createConnectedOrderPaymentService } from "./connected-order-payment-service"
import { createRuntimeConnectedPayoutService } from "./connected-payout-runtime"

const maxBodyBytes = 64 * 1024
const sourceParams = z.object({
  connectionId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  version: z
    .string()
    .regex(/^[1-9]\d{0,9}$/)
    .transform(Number)
    .pipe(z.number().int().max(2_147_483_647)),
})
const collectionHint = z.object({
  eventType: z.literal("SUCCESSFUL_TRANSACTION"),
  eventData: z.object({
    paymentReference: z.string().regex(/^col_[a-f0-9]{32}$/),
    transactionReference: z.string().regex(/^[A-Za-z0-9|_:-]{1,160}$/),
  }),
})
const terminalPayoutStatus = {
  SUCCESSFUL_DISBURSEMENT: "SUCCEEDED_UNPOSTED",
  FAILED_DISBURSEMENT: "FAILED",
  REVERSED_DISBURSEMENT: "REVERSED_UNPOSTED",
} as const
const disbursementHint = z.object({
  eventType: z.enum([
    "SUCCESSFUL_DISBURSEMENT",
    "FAILED_DISBURSEMENT",
    "REVERSED_DISBURSEMENT",
  ]),
  eventData: z.object({
    reference: z.string().regex(/^EWA[a-f0-9]{32}$/),
    transactionReference: z.string().regex(/^[A-Za-z0-9_.|:-]{1,128}$/),
  }),
})

async function checkDisbursementHint(
  authority: VerifiedConnectedMonnifyWebhook,
  payload: unknown,
) {
  const hint = disbursementHint.safeParse(payload)
  if (!hint.success) return { retry: false }
  const scope = await findConnectedMonnifyWebhookPayout(
    prisma,
    authority,
    hint.data.eventData,
  )
  const expected = terminalPayoutStatus[hint.data.eventType]
  if (
    !scope ||
    scope.status === expected ||
    scope.status === "REVERSED_UNPOSTED"
  )
    return { retry: false }

  const result = await createRuntimeConnectedPayoutService(prisma, {
    providerTimeoutMs: 2_000,
    retryUnauthorizedRead: false,
  }).reconcile(scope.actor, {
    payoutId: scope.payoutId,
    expectedConnection: {
      id: authority.connectionId,
      connectionVersion: authority.connectionVersion,
    },
  })
  const status = result.payout.status
  if (status === expected || status === "REVERSED_UNPOSTED")
    return { retry: false }
  // A reversal hint can arrive before Monnify's status API reflects the return.
  if (expected === "REVERSED_UNPOSTED") return { retry: true }
  return {
    retry:
      result.reconciliation !== "OBSERVED" ||
      (status !== "SUCCEEDED_UNPOSTED" && status !== "FAILED"),
  }
}

function registerMonnifyWebhook(
  app: OpenAPIHono,
  path: string,
  capability: "payment_confirmation" | "payouts",
) {
  app.post(
    path,
    bodyLimit({
      maxSize: maxBodyBytes,
      onError: (c) => c.json({ received: false }, 413),
    }),
    async (c) => {
      c.header("Cache-Control", "private, no-store")
      const scope = sourceParams.safeParse(c.req.param())
      const signature = c.req.header("monnify-signature")
      if (!scope.success || !signature || !/^[a-fA-F0-9]{128}$/.test(signature))
        return c.json({ received: false }, 401)

      const raw = await c.req.arrayBuffer().catch(() => null)
      if (!raw) return c.json({ received: false }, 400)
      if (raw.byteLength > maxBodyBytes) return c.json({ received: false }, 413)
      const rawBody = new Uint8Array(raw)
      try {
        const authority = await authenticateConnectedMonnifyWebhook(prisma, {
          connectionId: scope.data.connectionId,
          connectionVersion: scope.data.version,
          rawBody,
          signature,
          capability,
        })
        if (!authority) return c.json({ received: false }, 401)

        let payload: unknown
        try {
          payload = JSON.parse(
            new TextDecoder("utf-8", { fatal: true }).decode(rawBody),
          )
        } catch {
          return c.json({ received: false }, 400)
        }
        const { retry } =
          capability === "payouts"
            ? await checkDisbursementHint(authority, payload)
            : await checkCollectionHint(authority, payload)
        if (retry) {
          c.header("Retry-After", "30")
          return c.json({ received: false }, 503)
        }
        return c.json({ received: true }, 200)
      } catch {
        // The provider can retry an unavailable read. Do not emit the body, keys or references.
        c.header("Retry-After", "30")
        return c.json({ received: false }, 503)
      }
    },
  )
}

async function checkCollectionHint(
  authority: VerifiedConnectedMonnifyWebhook,
  payload: unknown,
) {
  const hint = collectionHint.safeParse(payload)
  if (!hint.success) return { retry: false }
  return createConnectedOrderPaymentService({
    db: prisma,
  }).checkMonnifyWebhook(authority, hint.data.eventData)
}

export function registerConnectedOrderPaymentWebhook(app: OpenAPIHono) {
  const basePath = "/api/banking/connected/monnify/:connectionId/:version"
  registerMonnifyWebhook(app, basePath, "payment_confirmation")
  registerMonnifyWebhook(app, `${basePath}/disbursement`, "payouts")
}
