import { CHANNEL_QUESTION_PART } from "@ewatrade/assistant/channels/draft-question"

/**
 * Saved-chat compatibility for app clients (the capability-negotiation pattern
 * of 10 Oct 2026, extended to answer fields). Display data only: no authority.
 *
 * - WhatsApp/Telegram step-question controls are never sent to an app.
 * - An installed mobile build older than the 18 Nov 2026 chat shape parses
 *   answers and drafts strictly, so it gets the answer without the
 *   `accountActivity` card (its text reply and `detail` stay) and sees drafts
 *   with S2–S5 fields as unavailable instead of failing to load the chat.
 */
export function generalMessagesForClient<Message extends { parts: unknown }>(
  messages: readonly Message[],
  options: { legacyMobile: boolean },
) {
  return messages.map((message) => {
    if (!Array.isArray(message.parts)) return message
    const parts = message.parts.flatMap((part: unknown) => {
      if (!part || typeof part !== "object" || !("type" in part)) return [part]
      if (part.type === CHANNEL_QUESTION_PART) return []
      if (
        options.legacyMobile &&
        part.type === "data-general-answer" &&
        "data" in part &&
        part.data &&
        typeof part.data === "object" &&
        "accountActivity" in part.data
      ) {
        const { accountActivity: _, ...data } = part.data
        return [{ ...part, data }]
      }
      return [part]
    })
    return parts.length === message.parts.length &&
      parts.every((part, index) => part === (message.parts as unknown[])[index])
      ? message
      : { ...message, parts }
  })
}

/** Draft fields added by S2–S5 that an older installed app's strict schema refuses. */
const newerDraftFields: Readonly<Record<string, readonly string[]>> = {
  money_transfer_simple: ["summaryPrompt", "belowZero", "receipt"],
  expense_record_simple: ["belowZero"],
}
export function legacyMobileCanParseDraft(payload: unknown) {
  if (!payload || typeof payload !== "object" || !("action" in payload))
    return true
  const fields = newerDraftFields[String(payload.action)] ?? []
  return !fields.some((field) => field in payload)
}
