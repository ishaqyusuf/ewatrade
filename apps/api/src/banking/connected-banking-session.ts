import { isAccountPrivacyAccessBlocked } from "@ewatrade/db/account-privacy-access"
import { TRPCError } from "@trpc/server"
import { requireBrowserIdentity } from "../assistant/channel-principal"
import type { TRPCContext } from "../trpc/init"

const freshnessMs = 15 * 60_000

export async function requireRecentBankingSignIn(
  ctx: Pick<
    TRPCContext,
    "db" | "session" | "qaSessionScope" | "isInternalRequest"
  >,
  now = new Date(),
) {
  const identity = requireBrowserIdentity(ctx.session)
  const { id, token } = identity.session
  if (ctx.qaSessionScope || ctx.isInternalRequest || token.startsWith("qas_"))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Use your own signed-in account to manage bank credentials.",
    })

  const refreshed = await ctx.db.session.findFirst({
    where: {
      id,
      token,
      userId: identity.user.id,
      expiresAt: { gt: now },
      createdAt: { gte: new Date(now.getTime() - freshnessMs), lte: now },
      qaAuthorizationId: null,
      qaTenantId: null,
      qaMembershipId: null,
      qaStoreId: null,
    },
    select: { id: true },
  })
  if (!refreshed)
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message:
        "Sign out and sign in again before connecting or replacing bank keys.",
    })
  if (await isAccountPrivacyAccessBlocked(ctx.db, identity.user.id))
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "Bank credentials cannot be changed while account deletion is processing.",
    })
}
