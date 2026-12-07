import {
  createWhatsAppOtpSender,
  readWhatsAppOtpConfig,
} from "@ewatrade/communications"
import {
  consumePhoneOtpSendBudget,
  isLocalPhoneAuth,
} from "@ewatrade/db/queries"
import {
  type ResolvedShoppingCode,
  ShoppingError,
  buildShoppingCodeUrl,
  discardShoppingSecureChallenge,
  startShoppingSecureChallenge,
} from "@ewatrade/db/shopping"
import { dispatchEmailMessages } from "@ewatrade/email"
import { resolveCustomerChatOrigin } from "@ewatrade/utils"
import { activeBusinessLogoMarkPath } from "@ewatrade/utils/business-logo"
import { getQaPolicyEnvironment } from "@ewatrade/utils/qa-policy-server"
import type { TRPCContext } from "../trpc/init"
import {
  createMobileOwnerOtpEmailMessages,
  shouldDispatchMobileOwnerOtpEmail,
} from "../trpc/routers/auth"

/** Codes are links on the app-linked customer host: https://chat.ewatrade.com/s/<token>. */
export function shoppingCodeOrigin(
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  return resolveCustomerChatOrigin({
    chatUrl: env.SHOPPING_CODE_URL ?? env.NEXT_PUBLIC_CHAT_URL ?? env.CHAT_URL,
  })
}

export function shoppingCodeLink(token: string) {
  return buildShoppingCodeUrl(shoppingCodeOrigin(), token)
}

/** What the "You're joining <Business>" screen shows. */
export function presentResolvedCode(resolved: ResolvedShoppingCode) {
  return {
    kind: resolved.code.kind,
    grants: resolved.grants,
    /** Access codes are joined (runner); shop codes are followed via `shop.follow`. */
    joinable: resolved.code.kind === "SHOPPING_ACCESS",
    business: {
      name: resolved.business.name,
      slug: resolved.business.slug,
      /** API-relative; prefix with the API origin. Null shows initials. */
      logoPath: activeBusinessLogoMarkPath(resolved.business.activeLogo),
    },
  }
}

export function requestNetwork(
  ctx: Pick<TRPCContext, "privacyClientIp" | "clientIp">,
) {
  return (
    ctx.privacyClientIp ?? ctx.clientIp ?? (isLocalPhoneAuth() ? "local" : null)
  )
}

/** Durable per-network budget for the public scan endpoints (15-minute window). */
const SCAN_BUDGETS = {
  resolve: 60,
  join: 20,
  /** Web Download taps creating install handoffs. */
  handoff: 20,
  /** First-launch claims and fingerprint matches. */
  claim: 30,
  /** New guest shoppers (app installs and browsers). */
  guest: 20,
} as const

export async function consumeShoppingScanBudget(
  ctx: Pick<TRPCContext, "db" | "privacyClientIp" | "clientIp">,
  kind: keyof typeof SCAN_BUDGETS,
) {
  const network = requestNetwork(ctx)
  if (!network)
    throw new ShoppingError(
      "TOO_MANY_REQUESTS",
      "Code checks are temporarily unavailable. Try again shortly.",
    )
  try {
    await consumePhoneOtpSendBudget(
      ctx.db,
      `shopping-${kind}:network:${network}`,
      SCAN_BUDGETS[kind],
      new Date(),
    )
  } catch {
    throw new ShoppingError(
      "TOO_MANY_REQUESTS",
      "Too many code scans from this network. Try again in a few minutes.",
    )
  }
}

/** Issues and delivers a secure-access code by email or WhatsApp. */
export async function sendShoppingSecureCode(
  ctx: Pick<TRPCContext, "db" | "privacyClientIp" | "clientIp">,
  input: { userId: string; channel: "email" | "phone"; address: string },
) {
  const network = requestNetwork(ctx)
  if (!network)
    throw new ShoppingError(
      "TOO_MANY_REQUESTS",
      "Verification is temporarily unavailable.",
    )
  const whatsApp =
    input.channel === "phone" && !isLocalPhoneAuth()
      ? readWhatsAppOtpConfig()
      : null
  if (input.channel === "phone" && !isLocalPhoneAuth() && !whatsApp)
    throw new ShoppingError(
      "VERIFICATION_FAILED",
      "WhatsApp codes aren't available yet. Use email instead.",
    )
  const issued = await startShoppingSecureChallenge(ctx.db, {
    ...input,
    network,
  })
  try {
    if (input.channel === "phone") {
      if (whatsApp)
        await createWhatsAppOtpSender(whatsApp)({
          phone: issued.address,
          code: issued.code,
        })
    } else if (shouldDispatchMobileOwnerOtpEmail()) {
      const messages = createMobileOwnerOtpEmailMessages({
        env: await getQaPolicyEnvironment(),
        code: issued.code,
        email: issued.address,
        expiresAt: issued.expiresAt,
        mode: "login",
      })
      const results = await dispatchEmailMessages(messages)
      if (results.some((result) => result.status === "failed"))
        throw new Error("Email delivery failed")
    }
  } catch {
    await discardShoppingSecureChallenge(ctx.db, issued).catch(() => undefined)
    throw new ShoppingError(
      "VERIFICATION_FAILED",
      "We couldn't send the code. Try again.",
    )
  }
  const fixed =
    input.channel === "phone"
      ? isLocalPhoneAuth()
      : !shouldDispatchMobileOwnerOtpEmail()
  return {
    channel: issued.channel,
    address: issued.address,
    expiresAt: issued.expiresAt,
    /** Local/development only, like the other sign-in codes. */
    devCode: fixed ? issued.code : null,
  }
}
