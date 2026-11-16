import { prisma } from "@ewatrade/db"
import { isAccountPrivacyAccessBlocked } from "@ewatrade/db/account-privacy-access"
import {
  ConnectedBankingDomainError,
  getConnectedPaymentRecoveryActor,
} from "@ewatrade/db/connected-banking"
import type { OpenAPIHono } from "@hono/zod-openapi"
import { bodyLimit } from "hono/body-limit"
import { z } from "zod"
import { safeCompare } from "../utils/safe-compare"
import { createConnectedOrderPaymentService } from "./connected-order-payment-service"

const recoveryJob = z
  .object({
    tenantId: z.string().trim().min(1).max(128),
    attemptId: z.string().trim().min(1).max(128),
  })
  .strict()

export function registerConnectedPaymentRecoveryRoute(app: OpenAPIHono) {
  app.post(
    "/api/internal/banking/payment-recovery",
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
      const parsed = recoveryJob.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return c.json({ code: "BAD_REQUEST" }, 400)

      try {
        const current = await getConnectedPaymentRecoveryActor(
          prisma,
          parsed.data,
        )
        if (
          current &&
          !(await isAccountPrivacyAccessBlocked(
            prisma,
            current.actor.actorUserId,
          ))
        )
          await createConnectedOrderPaymentService({ db: prisma }).check(
            current.actor,
            {
              storeId: current.storeId,
              attemptId: parsed.data.attemptId,
              checkingOnly: true,
            },
          )
        return c.json({ accepted: true })
      } catch (error) {
        if (error instanceof ConnectedBankingDomainError)
          return c.json(
            { code: "RECOVERY_REFUSED" },
            error.code === "FORBIDDEN" ? 403 : 409,
          )
        return c.json({ code: "RECOVERY_UNAVAILABLE" }, 503)
      }
    },
  )
}
