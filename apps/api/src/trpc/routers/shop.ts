import {
  ShoppingError,
  applyShopOrderCommand,
  cancelShopOrder,
  checkShopOnlineBag,
  claimShopHandoffByClipboard,
  claimShopHandoffByReferrer,
  confirmShopInstallHandoff,
  createShopInstallHandoff,
  createShopOrder,
  followShop,
  getShopOrder,
  listFollowedShops,
  listShopOrders,
  lookupShopItem,
  matchShopInstallHandoffs,
  openFollowedShop,
  readShopOnlineCatalog,
  reopenShopOrder,
  resolveShopCode,
  startShopperGuest,
  submitShopOnlineOrder,
  submitShopOrder,
  unfollowShop,
} from "@ewatrade/db/shopping"
import { resolveLegalSignupChoice } from "@ewatrade/utils/legal-approval"
import { z } from "zod"
import { consumeShoppingScanBudget, requestNetwork } from "../../shopping/codes"
import { mapShopping } from "../../shopping/errors"
import {
  storefrontHostOrigin,
  storefrontReceiptSecret,
} from "../../storefront/request-lifecycle"
import {
  authenticatedProcedure,
  createTRPCRouter,
  publicProcedure,
} from "../init"

const token = z.string().trim().min(1).max(200)

/** Coarse signals for the fingerprint match. Hashed server-side; never stored raw. */
export const shopHandoffSignalsSchema = z
  .object({
    platform: z.enum(["ios", "android", "other"]),
    osVersion: z.string().trim().max(32).nullish(),
    language: z.string().trim().max(35).nullish(),
    timeZone: z.string().trim().max(64).nullish(),
    screen: z
      .object({
        width: z.number().finite().min(0).max(10_000),
        height: z.number().finite().min(0).max(10_000),
      })
      .strict()
      .nullish(),
  })
  .strict()

function withoutCodeId<T extends { codeId: string }>(shop: T) {
  const { codeId: _codeId, ...rest } = shop
  return rest
}

/**
 * Deferred deep link for people who install the app from a shop-code page.
 * All public and rate limited per network; none of them opens anything: the
 * app shows the shop and the shopper continues.
 */
const shopHandoffRouter = createTRPCRouter({
  /**
   * Web Download tap. Returns the Play Store `referrer` value (Android) and a
   * code to copy (iOS). 24-hour expiry.
   */
  create: publicProcedure
    .input(z.object({ token, signals: shopHandoffSignalsSchema }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(async () => {
        await consumeShoppingScanBudget(ctx, "handoff")
        return createShopInstallHandoff(ctx.db, {
          token: input.token,
          network: requestNetwork(ctx),
          signals: input.signals,
        })
      }),
    ),

  /** Android first launch: the Play Install Referrer string (or just its token). */
  claimReferrer: publicProcedure
    .input(z.object({ referrer: z.string().trim().min(1).max(1024) }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(async () => {
        await consumeShoppingScanBudget(ctx, "claim")
        return claimShopHandoffByReferrer(ctx.db, input)
      }),
    ),

  /** iOS first launch: text from the native paste button. */
  claimClipboard: publicProcedure
    .input(z.object({ text: z.string().trim().min(1).max(2048) }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(async () => {
        await consumeShoppingScanBudget(ctx, "claim")
        return claimShopHandoffByClipboard(ctx.db, input)
      }),
    ),

  /** Fingerprint candidates from the last hour (0–3). Never claims. */
  match: publicProcedure
    .input(z.object({ signals: shopHandoffSignalsSchema }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(async () => {
        await consumeShoppingScanBudget(ctx, "claim")
        return matchShopInstallHandoffs(ctx.db, {
          network: requestNetwork(ctx),
          signals: input.signals,
        })
      }),
    ),

  /** The shopper tapped "Continue at <Shop>": claims (deletes) that match. */
  confirm: publicProcedure
    .input(
      z
        .object({
          handoffId: z.string().min(1).max(64),
          signals: shopHandoffSignalsSchema,
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      mapShopping(async () => {
        await consumeShoppingScanBudget(ctx, "claim")
        return confirmShopInstallHandoff(ctx.db, {
          handoffId: input.handoffId,
          network: requestNetwork(ctx),
          signals: input.signals,
        })
      }),
    ),
})

/**
 * Guest shopper per phone (app) or browser (web). Securing it later uses
 * `shopping.secure.*` (email, WhatsApp, Google, Apple) in place, or
 * `shopping.secure.attachGuest` after signing in to an existing account;
 * followed shops (and in-store orders) move without duplicates.
 */
const shopGuestRouter = createTRPCRouter({
  /**
   * Public, rate limited. Returns a bearer session for this device only; send
   * it as `Authorization: Bearer` (no `x-tenant-slug` needed for `shop.*`).
   */
  start: publicProcedure
    .input(
      z
        .object({
          surface: z.enum(["app", "web"]),
          ageBand: z.enum(["AGE_13_TO_15", "AGE_16_TO_17", "ADULT"]),
          installationId: z.string().trim().min(8).max(128).optional(),
          displayName: z.string().trim().max(80).optional(),
          legalVersion: z.string().trim().min(1).max(64).optional(),
          acceptedTerms: z.literal(true).optional(),
          acknowledgedPrivacyNotice: z.literal(true).optional(),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      mapShopping(async () => {
        if (ctx.session)
          throw new ShoppingError(
            "INVALID_INPUT",
            "You're already signed in on this device.",
          )
        let publication: ReturnType<typeof resolveLegalSignupChoice>
        try {
          publication = resolveLegalSignupChoice(input)
        } catch (error) {
          throw new ShoppingError(
            "INVALID_INPUT",
            error instanceof Error
              ? error.message
              : "Review the current Terms and Privacy Notice.",
          )
        }
        await consumeShoppingScanBudget(ctx, "guest")
        const guest = await startShopperGuest(ctx.db, {
          surface: input.surface,
          ageBand: input.ageBand,
          installationId: input.installationId,
          displayName: input.displayName,
          legalVersion: publication?.version ?? null,
        })
        return {
          token: guest.sessionToken,
          expiresAt: guest.expiresAt,
          userId: guest.userId,
          guest: true as const,
        }
      }),
    ),
})

const businessId = z.string().min(1).max(64)

/** The shopper's shops (guest or account). */
const shopFollowsRouter = createTRPCRouter({
  /** Last opened first; `lastOpened` is the shop to open on start. */
  list: authenticatedProcedure.query(({ ctx }) =>
    mapShopping(() =>
      listFollowedShops(ctx.db, { userId: ctx.session.user.id }),
    ),
  ),
  /** Shop switcher: open a followed shop (becomes the last opened). */
  open: authenticatedProcedure
    .input(z.object({ businessId }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        openFollowedShop(ctx.db, {
          userId: ctx.session.user.id,
          businessId: input.businessId,
        }),
      ),
    ),
  remove: authenticatedProcedure
    .input(z.object({ businessId }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        unfollowShop(ctx.db, {
          userId: ctx.session.user.id,
          businessId: input.businessId,
        }),
      ),
    ),
})

const clientId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/)
const orderId = z.string().min(1).max(64)
const quantity = z.number().int().min(1).max(999)

const orderCommand = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("add"),
      commandId: clientId,
      clientLineId: clientId,
      quantity,
      barcode: z.string().trim().min(1).max(120).optional(),
      offeringId: z.string().min(1).max(64).optional(),
      /** Add a barcode the shop doesn't list, for the cashier to price. */
      unlisted: z.literal(true).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("setQuantity"),
      commandId: clientId,
      clientLineId: clientId,
      quantity,
    })
    .strict(),
  z
    .object({
      kind: z.enum(["remove", "restore"]),
      commandId: clientId,
      clientLineId: clientId,
    })
    .strict(),
])

/**
 * In-store orders (the shop must have In-store on). All for the signed-in
 * shopper (guest or account) and only their own orders: someone else's order
 * id is NOT_FOUND.
 */
const shopOrdersRouter = createTRPCRouter({
  /**
   * Scan → the business's product and current price, or `unknown`.
   * `priceMinor: null` (`MISSING_PRICE`) shows "Ask the cashier for the price".
   */
  lookup: authenticatedProcedure
    .input(
      z
        .object({ businessId, barcode: z.string().trim().min(1).max(120) })
        .strict(),
    )
    .query(({ ctx, input }) =>
      mapShopping(() =>
        lookupShopItem(ctx.db, {
          tenantId: input.businessId,
          barcode: input.barcode,
        }),
      ),
    ),
  /** New order (or the same one for a replayed `clientOrderId`). */
  create: authenticatedProcedure
    .input(z.object({ businessId, clientOrderId: clientId }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        createShopOrder(ctx.db, {
          tenantId: input.businessId,
          shopperUserId: ctx.session.user.id,
          clientOrderId: input.clientOrderId,
        }),
      ),
    ),
  /** Offline-safe line command; a replayed `commandId` returns the first result. */
  command: authenticatedProcedure
    .input(z.object({ orderId, command: orderCommand }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        applyShopOrderCommand(ctx.db, {
          orderId: input.orderId,
          shopperUserId: ctx.session.user.id,
          command: input.command,
        }),
      ),
    ),
  /** Pay at the till: locks the order and returns its QR (`order.till`). */
  submit: authenticatedProcedure
    .input(z.object({ orderId }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        submitShopOrder(ctx.db, {
          orderId: input.orderId,
          shopperUserId: ctx.session.user.id,
        }),
      ),
    ),
  /** "Unlock to add items": back to OPEN; the till QR stops working. */
  reopen: authenticatedProcedure
    .input(z.object({ orderId }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        reopenShopOrder(ctx.db, {
          orderId: input.orderId,
          shopperUserId: ctx.session.user.id,
        }),
      ),
    ),
  cancel: authenticatedProcedure
    .input(z.object({ orderId }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        cancelShopOrder(ctx.db, {
          orderId: input.orderId,
          shopperUserId: ctx.session.user.id,
        }),
      ),
    ),
  /** The shopper's orders at one shop, newest first, with totals. */
  list: authenticatedProcedure
    .input(
      z
        .object({
          businessId,
          status: z.enum(["OPEN", "SUBMITTED", "CANCELLED"]).optional(),
        })
        .strict(),
    )
    .query(({ ctx, input }) =>
      mapShopping(() =>
        listShopOrders(ctx.db, {
          tenantId: input.businessId,
          shopperUserId: ctx.session.user.id,
          status: input.status,
        }),
      ),
    ),
  detail: authenticatedProcedure
    .input(z.object({ orderId }).strict())
    .query(({ ctx, input }) =>
      mapShopping(() =>
        getShopOrder(ctx.db, {
          orderId: input.orderId,
          shopperUserId: ctx.session.user.id,
        }),
      ),
    ),
})

const catalogId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,128}$/)
  .optional()

/**
 * Online in the app: the shop's live storefront (same catalog, plan cap,
 * prices, stock and order requests as its website), read through its own
 * storefront host. Signed in as a guest or an account; the shop must have
 * Online on (SHOP_NOT_AVAILABLE otherwise).
 */
const shopOnlineRouter = createTRPCRouter({
  catalog: authenticatedProcedure
    .input(
      z
        .object({
          businessId,
          category: catalogId,
          subcategory: catalogId,
          q: z.string().trim().max(120).optional(),
          after: z.string().max(512).optional(),
        })
        .strict(),
    )
    .query(({ ctx, input }) =>
      mapShopping(() => readShopOnlineCatalog(ctx.db, input)),
    ),
  /** Cart preview: current price, availability and stock per line. */
  check: authenticatedProcedure
    .input(
      z
        .object({
          businessId,
          lines: z
            .array(
              z
                .object({
                  itemId: z.string().min(1).max(128),
                  offeringId: z.string().min(1).max(128),
                  quantity: z.number().int().min(1).max(999),
                })
                .strict(),
            )
            .max(20),
        })
        .strict(),
    )
    .query(({ ctx, input }) =>
      mapShopping(() => checkShopOnlineBag(ctx.db, input)),
    ),
  /**
   * Sends the cart as a storefront order request (idempotent on
   * `order.clientRequestId`). Ends at "Order sent": the business confirms it
   * and sets delivery; the secure receipt page then shows how to pay.
   * Refusals the shopper can fix come back as `{ ok: false, message, … }`.
   */
  submit: authenticatedProcedure
    .input(z.object({ businessId, order: z.unknown() }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(async () => {
        const receiptSecret = storefrontReceiptSecret()
        if (!receiptSecret)
          throw new ShoppingError(
            "SHOP_NOT_AVAILABLE",
            "Online orders aren't available right now. Try again later.",
          )
        return submitShopOnlineOrder(ctx.db, input, {
          receiptSecret,
          originForHost: (host) => storefrontHostOrigin(host),
        })
      }),
    ),
})

/** The shopper side of shop codes (plan 2026-12-07 shop codes). */
export const shopRouter = createTRPCRouter({
  /**
   * Public, rate limited: a scanned shop code → the shop and the experiences
   * that are on. CODE_* refusals, CODE_WRONG_KIND for an access code,
   * SHOP_NOT_AVAILABLE when In-store and Online are both off.
   */
  resolve: publicProcedure
    .input(z.object({ token }).strict())
    .query(({ ctx, input }) =>
      mapShopping(async () => {
        await consumeShoppingScanBudget(ctx, "resolve")
        return withoutCodeId(await resolveShopCode(ctx.db, input.token))
      }),
    ),
  handoff: shopHandoffRouter,
  guest: shopGuestRouter,
  /**
   * Signed in (guest or account): follow the scanned (or handed-off) shop and
   * make it the last opened. Idempotent.
   */
  follow: authenticatedProcedure
    .input(
      z
        .object({
          token,
          source: z.enum(["SCAN", "HANDOFF", "WEB"]).optional(),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        followShop(ctx.db, {
          userId: ctx.session.user.id,
          token: input.token,
          source: input.source ?? "SCAN",
        }),
      ),
    ),
  follows: shopFollowsRouter,
  orders: shopOrdersRouter,
  online: shopOnlineRouter,
})
