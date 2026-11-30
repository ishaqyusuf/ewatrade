import {
  countMyBusinessAlerts,
  listMyBusinessAlerts,
  markMyBusinessAlertsRead,
  registerBusinessPushDevice,
  unregisterBusinessPushDevice,
} from "@ewatrade/db/queries"
import { TRPCError } from "@trpc/server"
import { z } from "zod"
import { type TRPCContext, createTRPCRouter, protectedProcedure } from "../init"

/**
 * Phone alerts for storefront activity and stock thresholds. Personal to the
 * signed-in member; the repository rechecks the active membership and role.
 */
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const pushToken = z.string().trim().min(10).max(255)

function viewer(ctx: TRPCContext) {
  const tenantId = ctx.tenantContext?.tenant.id
  const userId = ctx.session?.user.id
  if (!tenantId || !userId) throw new TRPCError({ code: "UNAUTHORIZED" })
  return { tenantId, userId }
}

export const businessAlertsRouter = createTRPCRouter({
  list: protectedProcedure
    .input(
      z
        .object({
          cursor: id.nullish(),
          limit: z.number().int().min(1).max(50).default(30),
        })
        .strict()
        .default({ limit: 30 }),
    )
    .query(({ ctx, input }) =>
      listMyBusinessAlerts(ctx.db, viewer(ctx), input),
    ),
  unreadCount: protectedProcedure.query(({ ctx }) =>
    countMyBusinessAlerts(ctx.db, viewer(ctx)),
  ),
  markRead: protectedProcedure
    .input(
      z
        .object({
          receiptIds: z.array(id).max(100).optional(),
          all: z.boolean().optional(),
          /** "push" when the member opened a phone notification. */
          source: z.enum(["push", "list"]).optional(),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      markMyBusinessAlertsRead(ctx.db, viewer(ctx), input),
    ),
  registerDevice: protectedProcedure
    .input(
      z
        .object({ token: pushToken, platform: z.enum(["ios", "android"]) })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      registerBusinessPushDevice(ctx.db, {
        userId: viewer(ctx).userId,
        token: input.token,
        platform: input.platform,
      }),
    ),
  unregisterDevice: protectedProcedure
    .input(z.object({ token: pushToken }).strict())
    .mutation(({ ctx, input }) =>
      unregisterBusinessPushDevice(ctx.db, {
        userId: viewer(ctx).userId,
        token: input.token,
      }),
    ),
})
