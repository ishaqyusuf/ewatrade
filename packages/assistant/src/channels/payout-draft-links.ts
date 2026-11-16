import { z } from "zod"
import { trustedAssistantAppOrigin } from "./conversation-links"

/** Navigation identity only. A personal session and matching business are required by the draft reader. */
export const assistantPayoutDraftIdSchema = z
  .string()
  .regex(
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
  )

export function assistantPayoutDraftPath(draftId: unknown): string | undefined {
  const id = assistantPayoutDraftIdSchema.safeParse(draftId)
  if (id.success) return `/open/assistant-payout/${id.data}`
}

export function assistantPayoutDraftAppLink(
  draftId: unknown,
  trustedAppOrigin: string,
): string | undefined {
  const path = assistantPayoutDraftPath(draftId)
  const origin = trustedAssistantAppOrigin(trustedAppOrigin)
  if (path && origin) return new URL(path, origin).href
}

export function assistantPayoutDraftFormPath(
  draftId: unknown,
): string | undefined {
  const id = assistantPayoutDraftIdSchema.safeParse(draftId)
  if (!id.success) return
  const query = new URLSearchParams({
    financeSheet: "connect-bank",
    bankView: "assistant-payout",
    bankDraftId: id.data,
  })
  return `/?${query}`
}
