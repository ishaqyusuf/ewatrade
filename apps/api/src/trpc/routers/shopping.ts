import {
  SHOPPING_TRIPS_PERMISSION,
  ShoppingError,
  getOrActivateShopCode,
  getShoppingSettings,
  readShoppingAccess,
  reissueShopCode,
  setShopExperiences,
  setShoppingEnabled,
} from "@ewatrade/db/shopping"
import { z } from "zod"
import { shoppingCodeLink } from "../../shopping/codes"
import { mapShopping } from "../../shopping/errors"
import { shopOwnerProcedure } from "../../shopping/procedures"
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

/** Owner/admin switches; readable and writable while Shopping is still off. */
const settingsRouter = createTRPCRouter({
  /** Errand switch, the two customer experiences, and whether Online can be on. */
  get: shopOwnerProcedure.query(({ ctx }) =>
    mapShopping(() =>
      getShoppingSettings(ctx.db, {
        tenantId: ctx.shop.tenantId,
        slug: ctx.shop.slug,
      }),
    ),
  ),
  /**
   * In-store / Online customer experiences (both off by default). Online
   * needs a live storefront: STOREFRONT_NOT_LIVE otherwise.
   */
  setExperiences: shopOwnerProcedure
    .input(
      z
        .object({
          inStore: z.boolean().optional(),
          online: z.boolean().optional(),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        setShopExperiences(ctx.db, {
          tenantId: ctx.shop.tenantId,
          slug: ctx.shop.slug,
          actorUserId: ctx.shop.userId,
          ...input,
        }),
      ),
    ),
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

function presentShopCode(code: {
  id: string
  kind: string
  status: string
  token: string
  tokenHint: string
  createdAt: Date
}) {
  return {
    id: code.id,
    kind: code.kind,
    status: code.status,
    token: code.token,
    tokenHint: code.tokenHint,
    url: shoppingCodeLink(code.token),
    createdAt: code.createdAt,
  }
}

/** Owner: the public shop code to print (banner, counter card, flyer). */
const shopCodeRouter = createTRPCRouter({
  /** Activates the business's shop code on first ask; same code afterwards. */
  current: shopOwnerProcedure.query(({ ctx }) =>
    mapShopping(async () =>
      presentShopCode(
        await getOrActivateShopCode(ctx.db, {
          tenantId: ctx.shop.tenantId,
          actorUserId: ctx.shop.userId,
        }),
      ),
    ),
  ),
  /** Switches the printed code off and issues a new one; followers keep the shop. */
  reissue: shopOwnerProcedure.mutation(({ ctx }) =>
    mapShopping(async () =>
      presentShopCode(
        await reissueShopCode(ctx.db, {
          tenantId: ctx.shop.tenantId,
          actorUserId: ctx.shop.userId,
        }),
      ),
    ),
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
  shopCode: shopCodeRouter,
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
