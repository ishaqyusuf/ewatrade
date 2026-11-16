import {
  statedAmountDescription,
  statedAmountPattern,
  statedAmountToMinor,
} from "@ewatrade/assistant/general/stated-money"
import type { ModelMessage } from "ai"
import { z } from "zod"

const bankNumber = /(?<!\d)(?:\d[ .-]?){9}\d(?!\d)/u
const authenticationDetail =
  /\b(?:api[\s_-]*key|secret[\s_-]*key|password|otp|pin|verification[\s_-]*code|account[\s_-]*(?:number|no\.?))\s*(?:\bis\b\s*|[:=#-]\s*)?\S+/giu
const sensitiveLabel =
  /(?:https?:\/\/|\b(?:api[\s_-]*key|secret[\s_-]*key|password|otp|pin|verification[\s_-]*code|account[\s_-]*(?:number|no\.?))\b)/iu
const safeLabel = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine(
    (value) => !bankNumber.test(value) && !sensitiveLabel.test(value),
    "Enter only a short name or purpose. Enter bank and sign-in details in EwaTrade.",
  )

export const connectedPayoutDraftToolInput = z
  .object({
    amount: z
      .string()
      .trim()
      .regex(statedAmountPattern)
      .refine(
        (value) =>
          statedAmountPattern.test(value) &&
          BigInt(statedAmountToMinor(value, "string")) > 0n,
      )
      .describe(statedAmountDescription),
    payee: safeLabel.optional().describe("Recipient display name only."),
    purpose: safeLabel.optional().describe("Short payout purpose only."),
  })
  .strict()

/** An explicit request to send funds, distinct from recording an earlier movement. */
export function isConnectedPayoutRequest(text: string) {
  if (
    /\b(?:record|log|book|post|already (?:sent|paid|transferred)|payment links?|receipts?|invoices? links?|messages?)\b/iu.test(
      text,
    )
  )
    return false
  return (
    /\b(?:draft|prepare|start|make|create)\b[^\n.!?]{0,42}\bpayout\b/iu.test(
      text,
    ) ||
    /^\s*(?:(?:please|can you|could you|i want to|i need to)\s+)?pay\s+\S/iu.test(
      text,
    ) ||
    /^\s*(?:connected\s+)?payout\s+(?:to|of|for)\b/iu.test(text) ||
    /\b(?:send|pay)\s+(?:out\s+)?(?:₦|ngn\b|[\d]|money\b|funds\b|(?:the\s+|my\s+)?(?:supplier|bill|vendor|expense)\b)/iu.test(
      text,
    ) ||
    /\b(?:pay|send)\b[^\n!?]{1,80}(?:₦\s*\d|\bngn\s*\d|\b\d[\d,.]*\s*(?:naira|k\b)|\b\d[\d,.]*\s+to\b)/iu.test(
      text,
    ) ||
    /\b(?:pay|send)\b[^\n!?]{1,80}\bnaira\b/iu.test(text) ||
    /\btransfer\b[^\n!?]{1,80}\bnow\b/iu.test(text)
  )
}

function messageText(message: ModelMessage) {
  return typeof message.content === "string"
    ? message.content
    : message.content
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("\n")
}

export function isPayoutAmountReply(text: string, messages: ModelMessage[]) {
  if (
    !/^(?:₦|ngn\s*)?\s*\d[\d,.]*(?:\s*(?:k|naira))?\s*$/iu.test(text.trim()) &&
    !/^(?:[a-z]+[- ]+){1,8}naira$/iu.test(text.trim())
  )
    return false
  const latestUser = messages.findLastIndex(
    (message) => message.role === "user",
  )
  const earlier = latestUser < 0 ? messages : messages.slice(0, latestUser)
  const prompt = earlier.at(-1)
  const request = earlier.findLast((message) => message.role === "user")
  return Boolean(
    request &&
      prompt?.role === "assistant" &&
      /\b(?:how much|what amount|which amount|amount to send)\b/iu.test(
        messageText(prompt),
      ) &&
      isConnectedPayoutRequest(messageText(request)),
  )
}

function stripBankDetails(text: string) {
  return text
    .replace(authenticationDetail, "[enter in EwaTrade]")
    .replace(new RegExp(bankNumber.source, "gu"), "[enter in EwaTrade]")
}

export function payoutModelMessages(
  messages: ModelMessage[],
  payoutTurn: boolean,
) {
  let priorUserRequestedPayout = false
  return messages.map((message): ModelMessage => {
    if (message.role !== "user") return message
    const explicitPayout = isConnectedPayoutRequest(messageText(message))
    const privatePayoutContext =
      payoutTurn || explicitPayout || priorUserRequestedPayout
    priorUserRequestedPayout = explicitPayout
    if (!privatePayoutContext) return message
    if (typeof message.content === "string")
      return { ...message, content: stripBankDetails(message.content) }
    return {
      ...message,
      content: message.content.flatMap((part) =>
        part.type === "text"
          ? [{ ...part, text: stripBankDetails(part.text) }]
          : [],
      ),
    }
  })
}
