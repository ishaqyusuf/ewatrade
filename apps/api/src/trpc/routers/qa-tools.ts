import {
  QA_TEST_ENTITLEMENT_PLANS,
  QaTestEntitlementError,
  getAuthenticatedQaFixtureContext,
  getQaTestEntitlement,
  setQaTestEntitlement,
} from "@ewatrade/db/queries"
import { TRPCError } from "@trpc/server"
import { z } from "zod"
import { requireBrowserIdentity } from "../../assistant/channel-principal"
import { createTRPCRouter, protectedProcedure } from "../init"

type QaToolsContext = Parameters<
  Parameters<typeof protectedProcedure.query>[0]
>[0]["ctx"]

function fixtureContextFor(ctx: QaToolsContext) {
  return getAuthenticatedQaFixtureContext(ctx.db, {
    membershipId: ctx.tenantContext.membership.id,
    sessionId: requireBrowserIdentity(ctx.session).session.id,
    storeId: ctx.tenantContext.activeStore?.id ?? null,
    tenantId: ctx.tenantId,
    userId: ctx.session.user.id,
  })
}

/** Test plans follow the verified QA login and the ordinary billing role. */
async function requireQaTestPlanAccess(ctx: QaToolsContext) {
  if (!["OWNER", "ADMIN"].includes(ctx.tenantContext.membership.role))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Only the owner or an admin can change the QA test plan.",
    })
  if (!(await fixtureContextFor(ctx)))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "QA tools are not available for this login.",
    })
}

export const qaToolsRouter = createTRPCRouter({
  fixtureContext: protectedProcedure
    // This key partitions client caches; authentication and scope come from ctx.
    .input(
      z
        .object({ scopeKey: z.string().max(512).optional() })
        .strict()
        .nullish(),
    )
    .query(({ ctx }) => fixtureContextFor(ctx)),

  testPlan: protectedProcedure.query(async ({ ctx }) => {
    await requireQaTestPlanAccess(ctx)
    return getQaTestEntitlement(ctx.db, { tenantId: ctx.tenantId })
  }),

  setTestPlan: protectedProcedure
    .input(
      z.discriminatedUnion("action", [
        z
          .object({
            action: z.literal("grant"),
            days: z.number().int().min(1).max(30),
            planId: z.enum(QA_TEST_ENTITLEMENT_PLANS),
          })
          .strict(),
        z.object({ action: z.literal("revoke") }).strict(),
      ]),
    )
    .mutation(async ({ ctx, input }) => {
      await requireQaTestPlanAccess(ctx)
      try {
        return await setQaTestEntitlement(
          ctx.db,
          input.action === "grant"
            ? {
                action: "grant",
                actorUserId: ctx.session.user.id,
                expiresAt: new Date(Date.now() + input.days * 86_400_000),
                planId: input.planId,
                tenantId: ctx.tenantId,
              }
            : {
                action: "revoke",
                actorUserId: ctx.session.user.id,
                tenantId: ctx.tenantId,
              },
        )
      } catch (error) {
        if (error instanceof QaTestEntitlementError)
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: error.message,
          })
        throw error
      }
    }),
})
