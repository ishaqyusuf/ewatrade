import {
  type ShoppingActor,
  ShoppingError,
  type ShoppingTripViewer,
  readShoppingAccess,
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

/**
 * Owner/admin settings that work whatever the switches say: the customer
 * experiences (In-store, Online) and the public shop code don't depend on the
 * errand switch.
 */
export const shopOwnerProcedure = protectedProcedure.use(
  async ({ ctx, next }) => {
    const access = await readShoppingAccess(ctx.db, {
      tenantId: ctx.tenantContext.tenant.id,
      membershipId: ctx.tenantContext.membership.id,
    })
    if (!access?.canManage || access.userId !== ctx.session.user.id)
      await mapShopping(async () => {
        throw new ShoppingError(
          "SHOPPING_OWNER_ONLY",
          "Only the business owner or an admin can do this.",
        )
      })
    return next({
      ctx: {
        ...ctx,
        shop: {
          tenantId: ctx.tenantContext.tenant.id,
          slug: ctx.tenantContext.tenant.slug,
          userId: ctx.session.user.id,
        },
      },
    })
  },
)

export function tripViewer(actor: ShoppingActor): ShoppingTripViewer {
  return { userId: actor.userId, canManage: actor.canManage }
}
