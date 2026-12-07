import {
  ShoppingError,
  claimShopHandoffByClipboard,
  claimShopHandoffByReferrer,
  confirmShopInstallHandoff,
  createShopInstallHandoff,
  followShop,
  listFollowedShops,
  matchShopInstallHandoffs,
  openFollowedShop,
  resolveShopCode,
  startShopperGuest,
  unfollowShop,
} from "@ewatrade/db/shopping"
import { resolveLegalSignupChoice } from "@ewatrade/utils/legal-approval"
import { z } from "zod"
import { consumeShoppingScanBudget, requestNetwork } from "../../shopping/codes"
import { mapShopping } from "../../shopping/errors"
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
})
