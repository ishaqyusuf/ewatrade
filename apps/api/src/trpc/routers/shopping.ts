import {
  SHOPPING_TRIPS_PERMISSION,
  ShoppingError,
  readShoppingAccess,
  setShoppingEnabled,
} from "@ewatrade/db/shopping"
import { z } from "zod"
import { mapShopping } from "../../shopping/errors"
import { createTRPCRouter, protectedProcedure } from "../init"
import {
  shoppingCodesRouter,
  shoppingPeopleRouter,
  shoppingSecureRouter,
} from "./shopping-join"
import {
  shoppingExportRouter,
  shoppingMallsRouter,
  shoppingPhotosRouter,
  shoppingPricesRouter,
  shoppingProductsRouter,
  shoppingTripsRouter,
} from "./shopping-trips"

/** Owner/admin switch; readable and writable while Shopping is still off. */
const settingsRouter = createTRPCRouter({
  setEnabled: protectedProcedure
    .input(z.object({ enabled: z.boolean() }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(async () => {
        const access = await readShoppingAccess(ctx.db, {
          tenantId: ctx.tenantContext.tenant.id,
          membershipId: ctx.tenantContext.membership.id,
        })
        if (!access?.canManage)
          throw new ShoppingError(
            "SHOPPING_OWNER_ONLY",
            "Only the business owner or an admin can switch Shopping on or off.",
          )
        return setShoppingEnabled(ctx.db, {
          tenantId: ctx.tenantContext.tenant.id,
          enabled: input.enabled,
          actorUserId: ctx.session.user.id,
        })
      }),
    ),
})

export const shoppingRouter = createTRPCRouter({
  /**
   * Never refuses for a member: tells the app whether to show Shopping. The
   * business switch and the permission are both required for `canRecord`.
   */
  access: protectedProcedure.query(async ({ ctx }) => {
    const access = await readShoppingAccess(ctx.db, {
      tenantId: ctx.tenantContext.tenant.id,
      membershipId: ctx.tenantContext.membership.id,
    })
    const enabled = access?.enabled === true
    return {
      business: {
        id: ctx.tenantContext.tenant.id,
        name: ctx.tenantContext.tenant.name,
        slug: ctx.tenantContext.tenant.slug,
        currencyCode: ctx.tenantContext.tenant.currencyCode,
      },
      enabled,
      permission: SHOPPING_TRIPS_PERMISSION,
      canRecord: enabled && access?.canRecord === true,
      canManage: access?.canManage === true,
    }
  }),
  settings: settingsRouter,
  codes: shoppingCodesRouter,
  people: shoppingPeopleRouter,
  secure: shoppingSecureRouter,
  malls: shoppingMallsRouter,
  trips: shoppingTripsRouter,
  products: shoppingProductsRouter,
  prices: shoppingPricesRouter,
  photos: shoppingPhotosRouter,
  export: shoppingExportRouter,
})
