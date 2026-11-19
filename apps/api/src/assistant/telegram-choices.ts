import {
  CHANNEL_CHOICE_CANCELLED,
  CHANNEL_CHOICE_EXPIRED,
} from "@ewatrade/assistant/channels/draft-question"
import {
  type TelegramInboxLease,
  resolveAssistantTelegramReplyChoice,
  stageAssistantTelegramOutbox,
} from "@ewatrade/db/assistant-telegram"
import type { GeneralContext } from "./general-context"
import {
  decideGeneralProposalInTransaction,
  inFreshGeneralTransaction,
} from "./general-proposals"
import {
  TELEGRAM_CHOICE_PREFIX,
  type TelegramReplyOptions,
  renderTelegramChosenReply,
} from "./telegram-render"

/**
 * l-ambig in Telegram (Workshop telegram-system 02): the saved answer's choices are
 * inline buttons. A tap becomes that choice's saved text as the user's next message,
 * and the question is edited to mark the pick, with its callbacks removed.
 */

const choicePattern = new RegExp(`^${TELEGRAM_CHOICE_PREFIX}([1-9]|10)$`)

export const telegramChoiceExpired =
  "That option expired or was replaced. Ask again, or type your answer here. Nothing was changed."

/**
 * Returns the saved choice text to run as a normal turn (with the exact draft
 * revision for a step question), a fixed `reply` when a step question's tap
 * expired or cancelled its draft, or null when the tap no longer matches the
 * newest saved answer of this chat under the same authority.
 */
export async function pickTelegramChoice(
  ctx: GeneralContext,
  claim: { lease: TelegramInboxLease; inbox: { messageId: string } },
  data: string,
  options: TelegramReplyOptions,
): Promise<
  | {
      text: string
      choice?: { proposalId: string; revision: number; text: string }
    }
  | { reply: string }
  | null
> {
  const index = Number(choicePattern.exec(data)?.[1])
  if (!index) return null
  return inFreshGeneralTransaction(ctx, async (fresh) => {
    const choice = await resolveAssistantTelegramReplyChoice(
      fresh.db,
      claim.lease,
      { providerMessageId: claim.inbox.messageId, index },
    )
    if (!choice) return null
    if ("expired" in choice) return { reply: CHANNEL_CHOICE_EXPIRED }
    const edited = renderTelegramChosenReply(choice.parts, choice.title, {
      ...options,
      messageId: choice.messageId,
    })
    // The mark is best effort: a failed edit never blocks the answer.
    if (edited)
      await stageAssistantTelegramOutbox(fresh.db, claim.lease, {
        editMessageId: claim.inbox.messageId,
        text: edited.text,
        html: true,
        ...(edited.buttons ? { buttons: edited.buttons } : {}),
      })
    // "Cancel" on a step question cancels exactly that draft revision.
    if ("cancel" in choice && choice.cancel && choice.draft) {
      const cancelled = await decideGeneralProposalInTransaction(fresh, {
        proposalId: choice.draft.proposalId,
        revision: choice.draft.revision,
        decision: "cancel",
      })
      return {
        reply:
          cancelled.status === "CANCELLED"
            ? CHANNEL_CHOICE_CANCELLED
            : CHANNEL_CHOICE_EXPIRED,
      }
    }
    return "draft" in choice && choice.draft
      ? {
          text: choice.title,
          choice: { ...choice.draft, text: choice.text },
        }
      : { text: choice.text }
  })
}
