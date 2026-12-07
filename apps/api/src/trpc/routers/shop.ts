import {
  claimShopHandoffByClipboard,
  claimShopHandoffByReferrer,
  confirmShopInstallHandoff,
  createShopInstallHandoff,
  matchShopInstallHandoffs,
  resolveShopCode,
} from "@ewatrade/db/shopping"
import { z } from "zod"
import { consumeShoppingScanBudget, requestNetwork } from "../../shopping/codes"
import { mapShopping } from "../../shopping/errors"
import { createTRPCRouter, publicProcedure } from "../init"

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
})
