import { prisma } from "@ewatrade/db"
import { ConnectedBankingDomainError } from "@ewatrade/db/connected-banking"
import {
  getConnectedPayoutDispatchActor,
  getConnectedPayoutObservationActor,
} from "@ewatrade/db/connected-bank-payouts"
import { enqueueConnectedPayoutObservation } from "@ewatrade/jobs/connected-bank-payouts"
import type { OpenAPIHono } from "@hono/zod-openapi"
import { bodyLimit } from "hono/body-limit"
import { z } from "zod"
import { safeCompare } from "../utils/safe-compare"
import { createRuntimeConnectedPayoutService } from "./connected-payout-runtime"

const payoutJob = z
  .object({
    tenantId: z.string().trim().min(1).max(128),
    payoutId: z.string().trim().min(1).max(128),
  })
  .strict()

export function registerConnectedPayoutDispatchRoute(app: OpenAPIHono) {
  for (const operation of ["dispatch", "observe"] as const)
    app.post(
      `/api/internal/banking/payout-${operation}`,
      bodyLimit({ maxSize: 512 }),
      async (c) => {
        c.header("Cache-Control", "private, no-store")
        if (
          !safeCompare(
            c.req.header("x-internal-key"),
            process.env.INTERNAL_API_KEY,
          )
        )
          return c.json({ code: "UNAUTHORIZED" }, 401)
        const parsed = payoutJob.safeParse(await c.req.json().catch(() => null))
        if (!parsed.success) return c.json({ code: "BAD_REQUEST" }, 400)

        const scope = parsed.data
        try {
          const service = createRuntimeConnectedPayoutService(prisma)
          if (operation === "observe") {
            const current = await getConnectedPayoutObservationActor(
              prisma,
              scope,
            )
            if (current)
              await service.reconcile(current, { payoutId: scope.payoutId })
          } else {
            const current = await getConnectedPayoutDispatchActor(prisma, scope)
            if (current)
              await service.dispatch(current, { payoutId: scope.payoutId })
            // This also covers a transport retry after the one durable dispatch claim.
            if (await getConnectedPayoutObservationActor(prisma, scope))
              await enqueueConnectedPayoutObservation(scope).catch(() => false)
          }
          return c.json({ accepted: true })
        } catch (error) {
          if (error instanceof ConnectedBankingDomainError)
            return c.json(
              { code: "DISPATCH_REFUSED" },
              error.code === "FORBIDDEN" ? 403 : 409,
            )
          return c.json({ code: "DISPATCH_UNAVAILABLE" }, 503)
        }
      },
    )
}
