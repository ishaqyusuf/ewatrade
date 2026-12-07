import { hashAccountPassword } from "@ewatrade/auth"
import {
  consumeMobileAppleChallenge,
  getMobileAppleChallenge,
} from "@ewatrade/db/queries"
import {
  ShoppingError,
  attachShoppingGuest,
  completeShoppingSecureChallenge,
  getOrCreateShoppingAccessCode,
  getShoppingSecureStatus,
  joinShoppingAsAccount,
  joinShoppingAsGuest,
  listShoppingCodeJoins,
  presentShop,
  reissueShoppingAccessCode,
  removeShoppingCodeJoin,
  resolveShoppingCode,
  revokeShoppingCode,
  secureShoppingGuestWithProvider,
} from "@ewatrade/db/shopping"
import { resolveLegalSignupChoice } from "@ewatrade/utils/legal-approval"
import { z } from "zod"
import { exchangeAppleAuthorizationCode } from "../../auth/apple-credentials"
import { verifyAppleIdToken } from "../../auth/mobile-apple"
import { verifyGoogleIdToken } from "../../auth/mobile-google"
import {
  consumeShoppingScanBudget,
  presentResolvedCode,
  sendShoppingSecureCode,
  shoppingCodeLink,
} from "../../shopping/codes"
import { mapShopping } from "../../shopping/errors"
import { shoppingOwnerProcedure } from "../../shopping/procedures"
import {
  authenticatedProcedure,
  createTRPCRouter,
  publicProcedure,
} from "../init"

const token = z.string().trim().min(1).max(200)
const id = z.string().min(1).max(64)

function presentCode(code: {
  id: string
  kind: string
  status: string
  token: string
  tokenHint: string
  grants: readonly string[]
  expiresAt: Date | null
  maxUses: number | null
  useCount: number
  createdAt: Date
}) {
  const { token: value, ...rest } = code
  return { ...rest, token: value, url: shoppingCodeLink(value) }
}

/** Codes: public resolve/join plus the owner's show, reissue and revoke. */
export const shoppingCodesRouter = createTRPCRouter({
  /**
   * Public, rate limited. What a scanned token means, or a refusal:
   * CODE_UNKNOWN, CODE_REVOKED, CODE_INACTIVE, CODE_EXPIRED, CODE_USED_UP,
   * SHOPPING_NOT_ENABLED (access code, errand off), SHOP_NOT_AVAILABLE (shop
   * code with In-store and Online off).
   */
  resolve: publicProcedure
    .input(z.object({ token }).strict())
    .query(({ ctx, input }) =>
      mapShopping(async () => {
        await consumeShoppingScanBudget(ctx, "resolve")
        const resolved = await resolveShoppingCode(ctx.db, input.token)
        return {
          ...presentResolvedCode(resolved),
          /** SHOP codes only: what the shop offers (see `shop.resolve`). */
          shop:
            resolved.code.kind === "SHOP"
              ? await presentShop(ctx.db, resolved.business.id)
              : null,
        }
      }),
    ),

  /**
   * Public, rate limited: scan without signing in. Returns a device-only
   * bearer session for the new (or same-install) guest. Send it as the
   * Authorization bearer with `x-tenant-slug: business.slug`.
   */
  joinAsGuest: publicProcedure
    .input(
      z
        .object({
          token,
          installationId: z.string().trim().min(8).max(128).optional(),
          displayName: z.string().trim().max(80).optional(),
          ageBand: z.enum(["AGE_13_TO_15", "AGE_16_TO_17", "ADULT"]),
          legalVersion: z.string().trim().min(1).max(64).optional(),
          acceptedTerms: z.literal(true).optional(),
          acknowledgedPrivacyNotice: z.literal(true).optional(),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      mapShopping(async () => {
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
        await consumeShoppingScanBudget(ctx, "join")
        const joined = await joinShoppingAsGuest(ctx.db, {
          token: input.token,
          installationId: input.installationId,
          displayName: input.displayName,
          ageBand: input.ageBand,
          legalVersion: publication?.version ?? null,
        })
        return {
          token: joined.sessionToken,
          expiresAt: joined.expiresAt,
          userId: joined.userId,
          reused: joined.reused,
          guest: true as const,
          business: joined.business,
        }
      }),
    ),

  /** Signed in: join this account (the app confirms first). Idempotent. */
  joinAsAccount: authenticatedProcedure
    .input(z.object({ token }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        joinShoppingAsAccount(ctx.db, {
          token: input.token,
          userId: ctx.session.user.id,
        }),
      ),
    ),

  /** Owner: the business's private access code (created on first ask), with its link. */
  current: shoppingOwnerProcedure.query(({ ctx }) =>
    mapShopping(async () =>
      presentCode(
        await getOrCreateShoppingAccessCode(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          actorUserId: ctx.shopping.userId,
        }),
      ),
    ),
  ),

  /** Owner: switch the current code off (unsecured guests lose access) and issue a new one. */
  reissue: shoppingOwnerProcedure
    .input(
      z
        .object({
          expiresAt: z.coerce.date().optional(),
          maxUses: z.number().int().min(1).max(10_000).optional(),
        })
        .strict()
        .optional(),
    )
    .mutation(({ ctx, input }) =>
      mapShopping(async () =>
        presentCode(
          await reissueShoppingAccessCode(ctx.db, {
            tenantId: ctx.shopping.tenantId,
            actorUserId: ctx.shopping.userId,
            expiresAt: input?.expiresAt,
            maxUses: input?.maxUses,
          }),
        ),
      ),
    ),

  /** Owner: switch a code off without issuing a new one. */
  revoke: shoppingOwnerProcedure
    .input(z.object({ codeId: id }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        revokeShoppingCode(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          codeId: input.codeId,
          actorUserId: ctx.shopping.userId,
        }),
      ),
    ),
})

/** Owner: who joined with a code, and removing one of them. */
export const shoppingPeopleRouter = createTRPCRouter({
  list: shoppingOwnerProcedure
    .input(z.object({ codeId: id.optional() }).strict().optional())
    .query(({ ctx, input }) =>
      mapShopping(() =>
        listShoppingCodeJoins(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          codeId: input?.codeId,
        }),
      ),
    ),
  remove: shoppingOwnerProcedure
    .input(z.object({ joinId: id }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        removeShoppingCodeJoin(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          joinId: input.joinId,
          actorUserId: ctx.shopping.userId,
        }),
      ),
    ),
})

const secureChannel = z.enum(["email", "phone"])

/**
 * "Keep access on any phone". Two ways, both without a duplicate membership:
 * - secure in place: the guest session verifies an email (+ optional
 *   password) or WhatsApp number, then signs in normally on any phone;
 * - attach: sign in to an existing account (email, WhatsApp, password,
 *   Google, Apple), then call attachGuest with the guest's old token.
 */
export const shoppingSecureRouter = createTRPCRouter({
  status: authenticatedProcedure.query(({ ctx }) =>
    mapShopping(() => getShoppingSecureStatus(ctx.db, ctx.session.user.id)),
  ),
  start: authenticatedProcedure
    .input(
      z
        .object({
          channel: secureChannel,
          address: z.string().trim().min(3).max(254),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        sendShoppingSecureCode(ctx, {
          userId: ctx.session.user.id,
          channel: input.channel,
          address: input.address,
        }),
      ),
    ),
  complete: authenticatedProcedure
    .input(
      z
        .object({
          channel: secureChannel,
          address: z.string().trim().min(3).max(254),
          code: z.string().regex(/^\d{6}$/),
          /** Email only: lets the shopper sign in with email + password later. */
          password: z.string().min(8).max(128).optional(),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      mapShopping(async () => {
        if (input.password && input.channel !== "email")
          throw new ShoppingError(
            "INVALID_INPUT",
            "Passwords go with an email address. WhatsApp sign-in uses a code.",
          )
        return completeShoppingSecureChallenge(ctx.db, {
          userId: ctx.session.user.id,
          channel: input.channel,
          address: input.address,
          code: input.code,
          passwordHash: input.password
            ? await hashAccountPassword(input.password)
            : null,
        })
      }),
    ),
  /**
   * Secure in place with Google: links the verified Google identity to this
   * shopper and takes its verified email. Later "Continue with Google" (login)
   * on any phone opens the same account.
   */
  google: authenticatedProcedure
    .input(z.object({ idToken: z.string().trim().min(20) }).strict())
    .mutation(async ({ ctx, input }) => {
      const profile = await verifyGoogleIdToken({ idToken: input.idToken })
      return mapShopping(() =>
        secureShoppingGuestWithProvider(ctx.db, {
          userId: ctx.session.user.id,
          provider: "google",
          providerAccountId: profile.sub,
          email: profile.email,
          idToken: input.idToken,
        }),
      )
    }),
  /**
   * Secure in place with Apple. Get `challengeId` + nonce from
   * `auth.createMobileAppleChallenge`, sign in with Apple using the nonce,
   * then send the identity token and authorization code here.
   */
  apple: authenticatedProcedure
    .input(
      z
        .object({
          challengeId: z.string().uuid(),
          idToken: z.string().trim().min(20),
          authorizationCode: z.string().min(1).max(4096),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      mapShopping(async () => {
        const challenge = await getMobileAppleChallenge(
          ctx.db,
          input.challengeId,
        )
        if (!challenge)
          throw new ShoppingError(
            "VERIFICATION_FAILED",
            "Apple sign-in expired. Please try again.",
          )
        let verified: {
          sub: string
          aud: string
          email?: string
          encryptedRefreshToken: string
        }
        try {
          const profile = await verifyAppleIdToken({
            idToken: input.idToken,
            nonce: challenge.value,
          })
          const tokens = await exchangeAppleAuthorizationCode(
            input.authorizationCode,
            profile.aud,
          )
          const exchanged = await verifyAppleIdToken({
            idToken: tokens.idToken,
            nonce: challenge.value,
          })
          if (exchanged.sub !== profile.sub || exchanged.aud !== profile.aud)
            throw new Error("Apple authorization code identity mismatch.")
          await consumeMobileAppleChallenge(
            ctx.db,
            input.challengeId,
            challenge.value,
          )
          verified = {
            sub: profile.sub,
            aud: profile.aud,
            email: profile.email ?? exchanged.email,
            encryptedRefreshToken: tokens.encryptedRefreshToken,
          }
        } catch {
          throw new ShoppingError(
            "VERIFICATION_FAILED",
            "Apple sign-in could not be verified. Try again or use email.",
          )
        }
        return secureShoppingGuestWithProvider(ctx.db, {
          userId: ctx.session.user.id,
          provider: "apple",
          providerAccountId: verified.sub,
          email: verified.email,
          encryptedRefreshToken: verified.encryptedRefreshToken,
          clientId: verified.aud,
        })
      }),
    ),
  /** Signed in to the real account; `guestToken` is the guest's old bearer token. */
  attachGuest: authenticatedProcedure
    .input(z.object({ guestToken: z.string().min(16).max(200) }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        attachShoppingGuest(ctx.db, {
          guestSessionToken: input.guestToken,
          accountUserId: ctx.session.user.id,
        }),
      ),
    ),
})
