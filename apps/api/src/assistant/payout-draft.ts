import { createHmac } from "node:crypto"
import {
  ConnectedBankingDomainError,
  saveAssistantPayoutDraft,
} from "@ewatrade/db/connected-banking"
import { TRPCError } from "@trpc/server"
import {
  isLinkedAssistantIdentity,
  isLinkedWhatsAppIdentity,
  requireBrowserIdentity,
} from "./channel-principal"
import { type GeneralContext, requireGeneralScope } from "./general-context"
import { inFreshGeneralTransaction } from "./general-proposals"

/** The protected payout form handles recipient lookup and provider confirmation. */
export async function createAssistantPayoutDraft(
  ctx: GeneralContext,
  conversationId: string,
  input: { amountMinor: string; payee?: string; purpose?: string },
  options: { runId?: string } = {},
) {
  try {
    return await inFreshGeneralTransaction(ctx, async (fresh) => {
      const scope = requireGeneralScope(fresh)
      const linked = isLinkedAssistantIdentity(fresh.session)
      const whatsapp = isLinkedWhatsAppIdentity(fresh.session)
        ? fresh.session
        : null
      if (
        linked
          ? !whatsapp || fresh.assistantConversationId !== conversationId
          : fresh.isInternalRequest || fresh.qaSessionScope
      )
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Open your own business assistant to draft a payout.",
        })
      if (
        !linked &&
        requireBrowserIdentity(fresh.session).session.token.startsWith("qas_")
      )
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Use your own signed-in account to draft a payout.",
        })
      return saveAssistantPayoutDraft(
        fresh.db,
        {
          tenantId: scope.tenantId,
          storeId: scope.storeId,
          actorUserId: scope.userId,
          role: String(fresh.tenantContext.membership.role),
        },
        {
          ...input,
          conversationId,
          whatsAppBindingId: whatsapp?.principal.bindingId,
          clientIntentId: options.runId
            ? `assistant-payout-${createHmac(
                "sha256",
                process.env.ASSISTANT_APPROVAL_SIGNING_KEY ?? "",
              )
                .update(
                  JSON.stringify([
                    scope.tenantId,
                    scope.userId,
                    conversationId,
                    options.runId,
                  ]),
                )
                .digest("base64url")}`
            : undefined,
        },
      )
    })
  } catch (error) {
    if (error instanceof ConnectedBankingDomainError)
      throw new TRPCError({
        code:
          error.code === "NOT_FOUND" || error.code === "FORBIDDEN"
            ? error.code
            : error.code === "STALE_CONNECTION"
              ? "CONFLICT"
              : "BAD_REQUEST",
        message: error.message,
      })
    throw error
  }
}
