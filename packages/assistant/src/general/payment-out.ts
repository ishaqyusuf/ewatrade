import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { z } from "zod"
import { belowZeroQuestion, belowZeroWarningSchema } from "./below-zero"
import { collectedDetailsText } from "./collected-details"
import { isMoneyAccountCreateIntent } from "./money-account-create"
import { receiptSourceSchema } from "./receipt-source"
import { normalizedSaleName, saleFactsFromText } from "./simple-sale"
import { summaryChoices } from "./simple-transfer"

/**
 * Money already paid to someone outside the business. Payment out and
 * Expense record a paid expense with the recipient as payee; Owner withdrawal
 * records money the owner took out. Never creates an account.
 */
export const paymentOutTypes = [
  "PAYMENT_OUT",
  "EXPENSE",
  "OWNER_WITHDRAWAL",
] as const
export type PaymentOutType = (typeof paymentOutTypes)[number]
export const paymentOutTypeLabel: Record<PaymentOutType, string> = {
  PAYMENT_OUT: "Payment out",
  EXPENSE: "Expense",
  OWNER_WITHDRAWAL: "Owner withdrawal",
}

const id = z.string().trim().min(1).max(128)
/**
 * Optional fields are omitted until used, so older installed apps keep
 * parsing drafts. `ask` is the one open question, if any.
 */
export const paymentOutAction = z
  .object({
    action: z.literal("money_payment_out"),
    amountMinor: z
      .number()
      .int()
      .positive()
      .max(100_000_000_000_000)
      .optional(),
    /** The outside person or business; never one of the business's accounts. */
    recipientName: z.string().trim().min(1).max(160).optional(),
    fromAccountName: z.string().trim().min(1).max(200).optional(),
    fromMoneyAccountId: id.optional(),
    /** Omitted means Payment out. */
    type: z.enum(paymentOutTypes).optional(),
    expenseCategoryId: id.optional(),
    categoryName: z.string().trim().min(1).max(160).optional(),
    summary: z.string().trim().min(1).max(200).optional(),
    effectiveAt: z.iso.datetime().optional(),
    bookId: id.optional(),
    /**
     * `sent`: "Did it already go?" (send wording). `who`: "Is X one of your
     * accounts?" (move wording). `date`: a later date was given. `summary` /
     * `summary_text`: the one-time Add summary / Skip question.
     */
    ask: z.enum(["sent", "who", "date", "summary", "summary_text"]).optional(),
    /** The paying account would go below zero; omitted otherwise. */
    belowZero: belowZeroWarningSchema.optional(),
    /** Read from a bank receipt in chat (21o–21t); omitted otherwise. */
    receipt: receiptSourceSchema.optional(),
  })
  .strict()
export type PaymentOut = z.infer<typeof paymentOutAction>

export function paymentOutType(draft: PaymentOut): PaymentOutType {
  return draft.type ?? "PAYMENT_OUT"
}

export function paymentOutStep(draft: PaymentOut) {
  if (draft.ask === "sent" || draft.ask === "who" || draft.ask === "date")
    return draft.ask
  if (draft.amountMinor === undefined) return "amount"
  if (!draft.recipientName) return "recipient"
  if (!draft.fromMoneyAccountId) return "from"
  if (draft.belowZero && !draft.belowZero.acknowledged) return "balance"
  if (
    paymentOutType(draft) !== "OWNER_WITHDRAWAL" &&
    (!draft.expenseCategoryId || !draft.bookId)
  )
    return "category"
  if (
    !draft.summary &&
    (draft.ask === "summary" || draft.ask === "summary_text")
  )
    return "summary"
  return "review"
}

/** Drops undefined keys so stored payloads omit unused optional fields. */
export function compactPaymentOut(draft: PaymentOut): PaymentOut {
  return Object.fromEntries(
    Object.entries(draft).filter(([, value]) => value !== undefined),
  ) as PaymentOut
}

const amountWords = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?(?:\s*(?:k|thousand|m|million))?`
const months = String.raw`(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)`
const notAfterAmount = String.raw`(?![\d.\p{L}]|,\d|\s+${months})`
const stop = String.raw`(?=\s+(?:from|for|to|today|yesterday|this|on|via|using|with|at|by|tomorrow|last|as|summary)\b|[,;.!?\n]|$)`
const personName = String.raw`[\p{L}][\p{L}\p{N} .’'&-]*?`
/** Words that make "paid rent 50k" an expense, not a person. */
const expenseWords =
  /^(?:rent|fuel|diesel|petrol|gas|salary|salaries|wages?|transport|levy|tax(?:es)?|electricity|nepa|light|water|repairs?|feed|data|airtime|bills?|food|stock|goods)$/i

function amountFrom(token: string | undefined) {
  if (!token) return undefined
  return saleFactsFromText(`amount ${token.replace(/\s*naira$/i, "")}`)
    .receivedMinor
}

/** Facts in a payment-out request or a labelled correction. */
export function paymentOutFactsFromText(input: string): Partial<PaymentOut> {
  const text = collectedDetailsText(input).trim()
  const facts: Partial<PaymentOut> = {}
  const amount =
    text.match(
      new RegExp(
        String.raw`^(?:₦|NGN\s*)?\s*(${amountWords})${notAfterAmount}`,
        "iu",
      ),
    )?.[1] ??
    text.match(
      new RegExp(
        String.raw`\b(?:transfer(?:red)?|sent|send|paid|pay|move|moved|gave|give|amount)(?:\s+(?:is|to))?\s*[:=]?\s*(?:₦|NGN\s*)?\s*(${amountWords})${notAfterAmount}`,
        "iu",
      ),
    )?.[1] ??
    text
      .match(
        new RegExp(
          String.raw`(?:₦\s*(${amountWords})|\b(\d[\d,.]*\s*(?:k|thousand|m|million))\b|\b(\d[\d,.]*)\s*naira\b)`,
          "iu",
        ),
      )
      ?.slice(1)
      .find(Boolean)
  const minor = amountFrom(amount)
  if (minor !== undefined) facts.amountMinor = minor
  const recipient =
    text.match(
      new RegExp(
        String.raw`\bto\s+(?!(?:my|the|our|your|an?)\s)(${personName})${stop}`,
        "iu",
      ),
    )?.[1] ??
    text.match(
      new RegExp(
        String.raw`^(?:i\s+)?(?:paid|gave|sent|send|pay|give|transferred)\s+(?![₦\d])(${personName})\s+(?:₦|NGN\s*)?\d`,
        "iu",
      ),
    )?.[1]
  const name = recipient?.trim().replace(/\s+(?:naira|ngn)$/i, "")
  if (name && !expenseWords.test(name) && !/\d/.test(name))
    facts.recipientName = name.slice(0, 160)
  const from = text
    .match(
      /\bfrom\s+([\p{L}][\p{L}\p{N} .’'-]*?)(?=\s+(?:to|for|today|yesterday|this|on|tomorrow|last|as)\b|[,;.!?\n]|$)/iu,
    )?.[1]
    ?.trim()
    .replace(/\s+account$/i, "")
  if (from) facts.fromAccountName = from
  const summary =
    text.match(/\b(?:note|summary)\s*:\s*([^\n]+)/i)?.[1] ??
    text.match(/^summary(?:\s+is)?\s+([^\n]+)$/i)?.[1] ??
    text.match(
      /\bfor\s+(\S[^\n]*?)\s*(?=\s+(?:today|yesterday|this\s+morning|from|to)\b|[.!]?\s*$)/i,
    )?.[1]
  if (summary?.trim()) facts.summary = summary.trim().slice(0, 200)
  const type =
    text.match(
      /\b(?:as\s+(?:an?\s+)?|type(?:\s+is)?\s*:?\s*|make\s+it\s+(?:an?\s+)?|change\s+(?:the\s+)?type\s+to\s+)(expense|owner(?:'?s)?\s+withdrawal|withdrawal|payment\s+out)\b/i,
    )?.[1] ??
    text.match(
      /^(expense|owner(?:'?s)?\s+withdrawal|payment\s+out)[.!]?$/i,
    )?.[1]
  if (type)
    facts.type = /withdrawal/i.test(type)
      ? "OWNER_WITHDRAWAL"
      : /expense/i.test(type)
        ? "EXPENSE"
        : "PAYMENT_OUT"
  const category = text.match(/^category(?:\s+is|:)?\s+([^\n]+)$/im)?.[1]
  if (category?.trim()) {
    facts.categoryName = category.trim().slice(0, 160)
    facts.type = "EXPENSE"
  }
  return facts
}

/**
 * "transfer 20k to Alaja", "20k sent to Alaja", "paid Alaja 5k" record a
 * payment; "move 20k to Alaja" asks whether Alaja is an account; "send 20k to
 * Alaja" asks whether it already went. Whether the name is an account is
 * decided against the Book, not here.
 */
export function paymentOutIntent(
  input: string,
): "record" | "move" | "send" | undefined {
  const text = collectedDetailsText(input).trim()
  if (!text || isMoneyAccountCreateIntent(text)) return undefined
  if (
    /\b(?:stock|inventory|products?|loan|refund|sales?|sold|orders?|invoices?|bills?|supplier|customer|payment\s+links?|links?|fees?|charges?|conversion|exchange|spent|spend|expenses?|receipts?|received|collected|deposit(?:ed)?|into|payout|owe[ds]?)\b/i.test(
      text,
    )
  )
    return undefined
  if (!paymentOutFactsFromText(text).recipientName) return undefined
  if (/^(?:please\s+)?(?:move|moved)\b/i.test(text)) return "move"
  if (/\balready\b/i.test(text)) return "record"
  if (
    /^(?:please\s+)?(?:(?:can|could)\s+you\s+|i\s+(?:want|need)\s+to\s+|let\s+me\s+)?(?:send|pay|give)\b/i.test(
      text,
    )
  )
    return "send"
  if (/\b(?:transfer(?:red)?|sent|paid|gave|money\s+transfer)\b/i.test(text))
    return "record"
  // "20k to Alaja from Main bank": an amount first, then a recipient.
  if (/^(?:₦|NGN\s*)?\s*\d/i.test(text)) return "record"
  return undefined
}

/** Account-like words: "Ada Opay" or "Shop cash" is a move, never a person. */
const accountWords =
  /\b(?:bank|cash|till|wallet|savings|account|acct|pos|opay|palm\s*pay|monie\s*point|kuda|momo|mobile\s*money|float|drawer|safe)\b/i

/** Whether a typed name is (or reads like) one of the business's accounts. */
export function isOwnMoneyAccountName(
  name: string,
  accounts: Array<{ name: string; purpose: string }>,
) {
  const value = normalizedSaleName(name)
  if (accounts.some((account) => normalizedSaleName(account.name) === value))
    return true
  if (value === "cash" && accounts.some((a) => a.purpose === "CASH"))
    return true
  return accountWords.test(name)
}

export const isSomeoneIPaidReply = (text: string) =>
  /^(?:someone\s+i\s+paid|someone\s+else|not\s+(?:my|our)\s+account|an?\s+(?:person|outsider)|payment\s+out|outside)[.!]?$/i.test(
    text.trim(),
  )
export const isMyAccountReply = (text: string) =>
  /^(?:my\s+account|mine|it'?s\s+mine|my\s+own\s+account|our\s+account)[.!]?$/i.test(
    text.trim(),
  )
export const isAlreadySentReply = (text: string) =>
  /^(?:already\s+(?:sent|paid|went|gone|transferred)|it\s+(?:already\s+)?went|sent|yes,?\s+(?:already|it\s+went))[.!]?$/i.test(
    text.trim(),
  )
export const isNotYetReply = (text: string) =>
  /^(?:not\s+(?:yet|sent(?:\s+yet)?)|no,?\s+not\s+yet)[.!]?$/i.test(text.trim())

const money = (minor: number | undefined, currencyCode: string) =>
  formatFinanceMoney(String(minor ?? 0), currencyCode || "NGN")

/** The one open question, worded as in the Workshop scenes. */
export function paymentOutQuestion(
  draft: PaymentOut,
  options: { currencyCode: string; channel?: boolean },
):
  | { question: string; choices: Array<{ label: string; text: string }> }
  | undefined {
  const choice = (label: string) => ({ label, text: label })
  const amount = money(draft.amountMinor, options.currencyCode)
  const who = draft.recipientName ?? "them"
  const bold = (value: string) => (options.channel ? `*${value}*` : value)
  const reply = (labels: string[]) =>
    options.channel
      ? `\n\nReply ${labels.map((label) => `*${label}*`).join(" or ")}.`
      : ""
  switch (paymentOutStep(draft)) {
    case "sent":
      return {
        question: `Did the ${amount} already go to ${who}?${reply(["Already sent", "Not yet"])}`,
        choices: ["Already sent", "Not yet"].map(choice),
      }
    case "who":
      return {
        question: options.channel
          ? `Is *${who}* one of your accounts?\n_None of your accounts is called ${who}._${reply(["Someone I paid", "My account"])}`
          : `Is ${who} one of your accounts? None of them is called ${who}.`,
        choices: ["Someone I paid", "My account"].map(choice),
      }
    case "date":
      return {
        question: `⚠️ Payments can't be dated after today.\nWhen did the ${amount} leave?${reply(["Today", "Yesterday", "Not sent yet"])}`,
        choices: ["Today", "Yesterday", "Not sent yet"].map(choice),
      }
    case "amount":
      return {
        question: `How much was paid to ${bold(who)}?`,
        choices: [],
      }
    case "recipient":
      return { question: "Who was it paid to?", choices: [] }
    case "from":
      return {
        question: options.channel
          ? `💸 *${who}* isn't one of your accounts, so this is a payment out.\nWhich account did the ${amount} leave? Send the account name.`
          : `${who} isn't one of your accounts. Which account did the ${amount} leave?`,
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
    case "category":
      return {
        question: options.channel
          ? `Which expense was the ${amount}? Send the category name.`
          : `Which expense was the ${amount}?`,
        choices: [],
      }
    case "summary":
      return draft.ask === "summary_text"
        ? {
            question: options.channel
              ? "Send the summary, like `fuel money` or `rent`."
              : "Send the summary, like fuel money or rent.",
            choices: [],
          }
        : {
            question: `Add a summary?${reply(["Add summary", "Skip"])}`,
            choices: summaryChoices,
          }
    default:
      return undefined
  }
}

/** "Not yet": chat only records; sending is the connected payout form. */
export function paymentOutNotSentText(
  draft: Pick<PaymentOut, "recipientName">,
  channel = false,
) {
  const who = draft.recipientName ?? "them"
  return channel
    ? `🔗 To pay ${who} now, use the payout form in the app.\n_Nothing was recorded here._`
    : `To pay ${who} now, use the payout form in EwaTrade. The assistant only records money that already went. Nothing was recorded.`
}

/** "₦20,000.00 to Alaja · Payment out". */
export function paymentOutLabel(draft: PaymentOut, currencyCode: string) {
  return `${draft.amountMinor === undefined ? "Amount pending" : money(draft.amountMinor, currencyCode)} to ${draft.recipientName ?? "someone outside"} · ${paymentOutTypeLabel[paymentOutType(draft)]}`
}

/**
 * Editor fields back into a draft. Amount in major units; `effectiveAt` is
 * the reviewed value when unchanged, omitted for now, or another day's ISO.
 */
export function paymentOutFromForm(
  initial: PaymentOut,
  form: {
    amount: string
    recipientName: string
    fromMoneyAccountId?: string
    fromAccountName?: string
    type: PaymentOutType
    expenseCategoryId?: string
    categoryName?: string
    effectiveAt?: string
    summary: string
  },
): { ok: true; payload: PaymentOut } | { ok: false; error: string } {
  const amount = form.amount.trim().replaceAll(",", "")
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(amount) || /^0*(?:\.0*)?$/.test(amount))
    return { ok: false, error: "Enter the amount paid." }
  const [whole = "0", fraction = ""] = amount.split(".")
  const amountMinor = Number(
    BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0")),
  )
  const recipientName = form.recipientName.trim()
  if (!recipientName || recipientName.length > 160)
    return { ok: false, error: "Enter who it was paid to." }
  if (!form.fromMoneyAccountId && !form.fromAccountName?.trim())
    return { ok: false, error: "Choose the account it left." }
  if (
    form.effectiveAt &&
    new Date(form.effectiveAt).getTime() > Date.now() + 60_000
  )
    return { ok: false, error: "Payments can't be dated after today." }
  const summary = form.summary.trim()
  if (summary.length > 200)
    return { ok: false, error: "Keep the summary under 200 characters." }
  const expense = form.type === "EXPENSE"
  const parsed = paymentOutAction.safeParse(
    compactPaymentOut({
      action: "money_payment_out",
      amountMinor,
      recipientName,
      fromMoneyAccountId: form.fromMoneyAccountId || undefined,
      fromAccountName: form.fromAccountName?.trim() || undefined,
      type: form.type === "PAYMENT_OUT" ? undefined : form.type,
      // Payment out uses the configured fallback again; withdrawals have none.
      expenseCategoryId: expense
        ? form.expenseCategoryId || undefined
        : undefined,
      categoryName: expense
        ? form.categoryName?.trim() || undefined
        : undefined,
      summary: summary || undefined,
      // Unset means now: the server dates it when preparing.
      effectiveAt: form.effectiveAt,
      bookId: initial.bookId,
      // Kept only for the same account and amount when prepared again.
      belowZero: initial.belowZero,
      receipt: initial.receipt,
    }),
  )
  return parsed.success
    ? { ok: true, payload: parsed.data }
    : {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Check the details.",
      }
}
