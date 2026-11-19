import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { z } from "zod"
import { belowZeroQuestion, belowZeroWarningSchema } from "./below-zero"
import { collectedDetailsText } from "./collected-details"
import { isMoneyAccountCreateIntent } from "./money-account-create"
import { receiptSourceSchema } from "./receipt-source"
import { saleFactsFromText } from "./simple-sale"
const name = z.string().trim().min(1).max(200)
const id = z.string().trim().min(1).max(128)
export const simpleTransferAction = z
  .object({
    action: z.literal("money_transfer_simple"),
    amountMinor: z
      .number()
      .int()
      .positive()
      .max(100_000_000_000_000)
      .optional(),
    fromAccountName: name.optional(),
    fromMoneyAccountId: id.optional(),
    toAccountName: name.optional(),
    toMoneyAccountId: id.optional(),
    newToAccount: z
      .object({ name, kind: z.enum(["CASH", "BANK", "CLEARING"]) })
      .strict()
      .optional(),
    note: z.string().trim().max(400).default(""),
    effectiveAt: z.iso.datetime().optional(),
    attachmentIds: z.array(id).max(7).default([]),
    bookId: id.optional(),
    /**
     * Only while the one-time "Add a summary?" question is open: `ask` shows
     * Add summary / Skip, `adding` waits for the text. Omitted otherwise, so
     * reviewable drafts keep parsing in older installed apps.
     */
    summaryPrompt: z.enum(["ask", "adding"]).optional(),
    /** The source account would go below zero; omitted otherwise. */
    belowZero: belowZeroWarningSchema.optional(),
    /** Read from a bank receipt in chat (21q, 21r); omitted otherwise. */
    receipt: receiptSourceSchema.optional(),
  })
  .strict()
export type SimpleTransfer = z.infer<typeof simpleTransferAction>
export function simpleTransferStep(input: SimpleTransfer) {
  if (input.amountMinor === undefined) return "amount"
  if (!input.fromMoneyAccountId) return "from"
  if (!input.toMoneyAccountId && !input.newToAccount) return "to"
  if (input.belowZero && !input.belowZero.acknowledged) return "balance"
  if (input.summaryPrompt && !input.note) return "summary"
  return "review"
}

/** Add summary / Skip, the same pair for moves and payments out. */
export const summaryChoices = [
  { label: "Add summary", text: "Add summary" },
  { label: "Skip", text: "Skip" },
]
export const isAddSummaryReply = (text: string) =>
  /^(?:add\s+(?:a\s+)?summary|yes,?\s+add(?:\s+one)?)[.!]?$/i.test(text.trim())
export const isSkipSummaryReply = (text: string) =>
  /^(?:skip(?:\s+(?:it|summary))?|no(?:\s+summary)?|none)[.!]?$/i.test(
    text.trim(),
  )

/** The one open question on a move, worded as in the Workshop scenes. */
export function simpleTransferQuestion(
  draft: SimpleTransfer,
  options: { currencyCode: string; channel?: boolean },
):
  | { question: string; choices: Array<{ label: string; text: string }> }
  | undefined {
  switch (simpleTransferStep(draft)) {
    case "amount":
      return { question: "How much?", choices: [] }
    case "from":
      return {
        question:
          options.channel && draft.amountMinor !== undefined
            ? `Which account did the ${formatFinanceMoney(String(draft.amountMinor), options.currencyCode || "NGN")} come from?`
            : "Which account is it moving from?",
        choices: [],
      }
    case "to":
      return {
        question:
          options.channel && draft.amountMinor !== undefined
            ? `Which account did the ${formatFinanceMoney(String(draft.amountMinor), options.currencyCode || "NGN")} go to?`
            : "Which account is it going to?",
        choices: [],
      }
    case "balance":
      return draft.belowZero
        ? belowZeroQuestion(draft.belowZero, {
            accountName: draft.fromAccountName ?? "This account",
            currencyCode: options.currencyCode,
            channel: options.channel,
          })
        : undefined
    case "summary":
      return draft.summaryPrompt === "adding"
        ? {
            question: options.channel
              ? "Send the summary, like `end of day` or `rent`."
              : "Send the summary, like rent or end of day.",
            choices: [],
          }
        : {
            question: options.channel
              ? `Add a summary?\n_A few words on what the ${formatFinanceMoney(String(draft.amountMinor ?? 0), options.currencyCode || "NGN")} is for._\n\nReply *Add summary* or *Skip*.`
              : "Add a summary?",
            choices: summaryChoices,
          }
    default:
      return undefined
  }
}
export function isSimpleTransferIntent(text: string) {
  if (isMoneyAccountCreateIntent(text)) return false
  if (
    /\b(?:stock|inventory|product|loan|refund|sale|order|expense|supplier|fees?|charges?|conversion|exchange|will|tomorrow|planning|schedule)\b/i.test(
      text,
    )
  )
    return false
  return /^(?:please\s+)?(?:move|moved|transfer|transferred|record (?:a )?transfer|money transfer)\b/i.test(
    text.trim(),
  )
}
export function transferFactsFromText(input: string): Partial<SimpleTransfer> {
  const text = collectedDetailsText(input)
  const facts: Partial<SimpleTransfer> = {}
  const amount = text.match(
    /(?:^|\b(?:move|moved|transfer|transferred|amount))\s*[:=]?\s*[₦N]?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?(?:\s*(?:k|thousand|m|million))?)(?![\d.\p{L}]|,\d)/iu,
  )?.[1]
  if (amount)
    facts.amountMinor = saleFactsFromText(`amount ${amount}`).receivedMinor
  for (const [word, field] of [
    ["from", "fromAccountName"],
    ["to", "toAccountName"],
  ] as const) {
    const match = (
      text.match(
        new RegExp(
          `^(?:${word === "from" ? "source|from" : "destination|to"})(?: account)?(?: is|:)?[\\t ]+([^\\n]+)$`,
          "im",
        ),
      )?.[1] ??
      text.match(
        new RegExp(
          `\\b${word}\\s+([\\p{L}][\\p{L}\\p{N} .’'-]*?)(?=\\s+(?:from|to|for|today|yesterday|this|on|by|with|at|note)\\b|[,;.!?\\n]|$)`,
          "iu",
        ),
      )?.[1]
    )
      ?.trim()
      .replace(/\s+account$/i, "")
    if (match) facts[field] = match
  }
  // "… for XYZ": the summary. "note: …" and "summary …" still work.
  const note =
    text.match(/\b(?:note|summary)\s*:\s*([^\n]+)/i)?.[1]?.trim() ??
    text.match(/^summary(?:\s+is)?\s+([^\n]+)$/i)?.[1]?.trim() ??
    text
      .match(
        /\bfor\s+(\S[^\n]*?)\s*(?=\s+(?:today|yesterday|this\s+morning|from|to)\b|[.!]?\s*$)/i,
      )?.[1]
      ?.trim()
  if (note) facts.note = note.slice(0, 400)
  if (
    /^(?:no (?:note|summary)|clear (?:the )?(?:note|summary))\.?$/i.test(
      text.trim(),
    )
  )
    facts.note = ""
  const date = text.match(
    /\b(?:on|date(?: is|:)?)\s+(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))/i,
  )?.[1]
  if (date) facts.effectiveAt = date
  return facts
}
