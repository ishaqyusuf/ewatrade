import { prisma } from "@ewatrade/db"
import { authenticateConnectedMonnifyWebhook } from "@ewatrade/db/connected-banking"
import type { OpenAPIHono } from "@hono/zod-openapi"
import { bodyLimit } from "hono/body-limit"
import { z } from "zod"
import { createConnectedOrderPaymentService } from "./connected-order-payment-service"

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

export function registerConnectedOrderPaymentWebhook(app: OpenAPIHono) {
  app.post(
    "/api/banking/connected/monnify/:connectionId/:version",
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
        const hint = collectionHint.safeParse(payload)
        if (!hint.success) return c.json({ received: true }, 200)

        const { retry } = await createConnectedOrderPaymentService({
          db: prisma,
        }).checkMonnifyWebhook(authority, hint.data.eventData)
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
