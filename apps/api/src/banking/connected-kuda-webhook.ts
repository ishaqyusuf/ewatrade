import { prisma } from "@ewatrade/db"
import { ConnectedBankingDomainError } from "@ewatrade/db/connected-banking"
import { isConnectedBankingEnabledForTenant } from "@ewatrade/db/connected-banking-launch-gate"
import {
  KudaBusinessProvider,
  verifyKudaWebhookCredentials,
} from "@ewatrade/payments/connected-banking"
import type { OpenAPIHono } from "@hono/zod-openapi"
import { bodyLimit } from "hono/body-limit"
import { z } from "zod"
import { createConnectedBankingActivitySync } from "./connected-banking-activity-sync"

const maxBodyBytes = 64 * 1024
const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const connectionVersion = z.number().int().positive().max(2_147_483_647)
const webhookSource = z
  .object({
    tenantId: identifier,
    connectionId: identifier,
    connectionVersion,
    environment: z.enum(["TEST", "LIVE"]),
    username: z.string().min(1).max(128),
    password: z.string().min(1).max(25),
  })
  .strict()
const webhookSources = z.array(webhookSource).max(32)
const routeScope = z.object({
  connectionId: identifier,
  version: z
    .string()
    .regex(/^[1-9]\d{0,9}$/)
    .transform(Number)
    .pipe(connectionVersion),
})

function configuredSource(scope: z.output<typeof routeScope>) {
  const config = process.env.CONNECTED_BANKING_KUDA_WEBHOOKS
  if (!config || config.length > 16_384) return null
  try {
    const sources = webhookSources.safeParse(JSON.parse(config))
    if (!sources.success) return null
    const matches = sources.data.filter(
      (source) =>
        source.connectionId === scope.connectionId &&
        source.connectionVersion === scope.version,
    )
    const source = matches[0]
    if (matches.length !== 1 || !source) return null
    // A credential pair identifies exactly one prepared callback scope.
    if (
      sources.data.some(
        (other) =>
          other !== source &&
          other.username === source.username &&
          other.password === source.password,
      )
    )
      return null
    return source
  } catch {
    return null
  }
}

/** Configure this URL for the account's Kuda Transactions webhook. */
export function registerConnectedKudaWebhook(app: OpenAPIHono) {
  app.post(
    "/api/banking/connected/kuda/:connectionId/:version",
    bodyLimit({
      maxSize: maxBodyBytes,
      onError: (c) => c.json({ received: false }, 413),
    }),
    async (c) => {
      c.header("Cache-Control", "private, no-store")
      const parsed = routeScope.safeParse(c.req.param())
      const source = parsed.success ? configuredSource(parsed.data) : null
      const username = c.req.header("username")
      const password = c.req.header("password")
      if (
        !source ||
        !username ||
        username.length > 128 ||
        !password ||
        password.length > 136 ||
        !verifyKudaWebhookCredentials({ username, password }, source)
      )
        return c.json({ received: false }, 401)

      const production = process.env.APP_ENV === "production"
      if (
        !isConnectedBankingEnabledForTenant(source.tenantId) ||
        (source.environment === "LIVE") !== production
      )
        return c.json({ received: false }, 404)

      // Discard the bounded body. Connection selection and provider reads use
      // the configured source, independent of the notification contents.
      const body = await c.req.arrayBuffer().catch(() => null)
      if (!body) return c.json({ received: false }, 400)
      if (body.byteLength > maxBodyBytes)
        return c.json({ received: false }, 413)

      const scope = {
        connectionId: source.connectionId,
        connectionVersion: source.connectionVersion,
      }
      try {
        const connection = await prisma.bankConnection.findFirst({
          where: {
            id: source.connectionId,
            tenantId: source.tenantId,
            connectionVersion: source.connectionVersion,
            provider: "KUDA",
            environment: source.environment,
            status: "CONNECTED",
            providerSourceFingerprint: { not: null },
            tenant: {
              isActive: true,
              qaPurgeStartedAt: null,
              dataClassification: "LIVE",
            },
          },
          select: { connectedByUserId: true },
        })
        if (!connection) return c.json({ received: false }, 404)
        const owner = await prisma.membership.findFirst({
          where: {
            tenantId: source.tenantId,
            userId: connection.connectedByUserId,
            status: "ACTIVE",
            role: "OWNER",
          },
          select: { userId: true, role: true },
        })
        if (!owner) return c.json({ received: false }, 404)

        const result = await createConnectedBankingActivitySync({
          db: prisma,
          respectCooldown: true,
          providerTimeoutMs: 2_000,
          createProvider: (credentials, options) => {
            if (
              credentials.provider !== "KUDA" ||
              options.environment !== source.environment
            )
              throw new ConnectedBankingDomainError(
                "FORBIDDEN",
                "The configured Kuda source changed.",
              )
            return new KudaBusinessProvider(credentials, {
              ...options,
              retryUnauthorizedRead: false,
            })
          },
        }).syncStatementPage(
          {
            tenantId: source.tenantId,
            actorUserId: owner.userId,
            role: owner.role,
          },
          scope,
        )

        if (result.status === "IMPORTED") return c.json({ received: true }, 200)
      } catch (error) {
        if (error instanceof ConnectedBankingDomainError) {
          // The hook was authenticated. An upstream credential refusal needs
          // operator action and should not request another provider retry.
          if (error.code === "FORBIDDEN") return c.json({ received: true }, 200)
          if (
            error.code === "NOT_FOUND" ||
            error.code === "STALE_CONNECTION" ||
            error.code === "NOT_CONNECTED"
          )
            return c.json({ received: false }, 404)
        }
      }
      c.header("Retry-After", "60")
      return c.json({ received: false }, 503)
    },
  )
}
