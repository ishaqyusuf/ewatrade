import {
  type ShoppingActor,
  type ShoppingTripViewer,
  requireShoppingActor,
} from "@ewatrade/db/shopping"
import { protectedProcedure } from "../trpc/init"
import { mapShopping } from "./errors"

/**
 * Every shopping.* call: the business switch must be on and the member must
 * hold shopping.trips (owners and admins hold it implicitly). Both are reread
 * per request, never taken from a cached workspace context.
 */
export const shoppingProcedure = protectedProcedure.use(
  async ({ ctx, next }) => {
    const shopping = await mapShopping(() =>
      requireShoppingActor(ctx.db, {
        tenantId: ctx.tenantContext.tenant.id,
        membershipId: ctx.tenantContext.membership.id,
        userId: ctx.session.user.id,
      }),
    )
    return next({ ctx: { ...ctx, shopping } })
  },
)

/** Owner/admin only: codes, people, reopen, all trips, export. */
export const shoppingOwnerProcedure = protectedProcedure.use(
  async ({ ctx, next }) => {
    const shopping = await mapShopping(() =>
      requireShoppingActor(
        ctx.db,
        {
          tenantId: ctx.tenantContext.tenant.id,
          membershipId: ctx.tenantContext.membership.id,
          userId: ctx.session.user.id,
        },
        { manage: true },
      ),
    )
    return next({ ctx: { ...ctx, shopping } })
  },
)

export function tripViewer(actor: ShoppingActor): ShoppingTripViewer {
  return { userId: actor.userId, canManage: actor.canManage }
}
