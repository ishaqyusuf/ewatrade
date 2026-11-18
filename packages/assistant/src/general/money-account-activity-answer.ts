import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { z } from "zod"
import { signedMoney } from "./below-zero"
import { moneyDateLabel } from "./money-dates"
import { readRecordOriginSchema } from "./read-record-target"

/** Latest rows a chat shows (Workshop 21m); the app previews three of them. */
export const MONEY_ACCOUNT_ACTIVITY_ROWS = 5
export const MONEY_ACCOUNT_ACTIVITY_APP_PREVIEW = 3

const minor = z.string().regex(/^-?\d{1,20}$/)
const id = z.string().trim().min(1).max(128)

/**
 * One money account's latest recorded entries, newest first, from the
 * canonical account activity read. Display data only: the account page holds
 * the full statement; `origin` scopes the "View all" link.
 */
export const generalMoneyAccountActivitySchema = z
  .object({
    accountId: id,
    bookId: id,
    /** "Main bank ··4417". */
    account: z.string().min(1).max(240),
    currencyCode: z.string().regex(/^[A-Z]{3}$/),
    timeZone: z.string().min(1).max(64),
    balanceMinor: minor,
    rows: z
      .array(
        z
          .object({
            /** Who or what: "Alaja", "From Cash till Yaba", "Opening balance". */
            title: z.string().min(1).max(160),
            /** "Payment out", "Transfer". */
            kind: z.string().max(40).optional(),
            /** The summary or description, when it adds something. */
            note: z.string().max(240).optional(),
            effectiveAt: z.iso.datetime(),
            /** Money in is positive, money out negative. */
            amountMinor: minor,
            /** The account's recorded balance after this entry. */
            balanceAfterMinor: minor.optional(),
          })
          .strict(),
      )
      .max(MONEY_ACCOUNT_ACTIVITY_ROWS),
    /** Older entries exist on the account page. */
    more: z.boolean(),
    origin: readRecordOriginSchema,
  })
  .strict()
export type GeneralMoneyAccountActivity = z.infer<
  typeof generalMoneyAccountActivitySchema
>
type Row = GeneralMoneyAccountActivity["rows"][number]

/** "+₦10,000.00" in, "−₦20,000.00" out. */
export function activityAmount(amountMinor: string, currencyCode: string) {
  return BigInt(amountMinor) > 0n
    ? `+${formatFinanceMoney(amountMinor, currencyCode)}`
    : signedMoney(amountMinor, currencyCode)
}

/** Rows grouped under "Today", "Yesterday, 17 Nov", "Mon 16 Nov" in the Book's time zone. */
export function moneyAccountActivityDays(
  activity: Pick<GeneralMoneyAccountActivity, "rows" | "timeZone">,
  now = new Date(),
) {
  const days: Array<{ day: string; rows: Row[] }> = []
  for (const row of activity.rows) {
    // "Today, morning" is a draft date; a recorded day is just Today.
    const day = moneyDateLabel(row.effectiveAt, activity.timeZone, now).replace(
      /^Today, morning$/,
      "Today",
    )
    const last = days.at(-1)
    if (last?.day === day) last.rows.push(row)
    else days.push({ day, rows: [row] })
  }
  return days
}

/** The app's subline: "Payment out · shop repairs · Today, 8:43 am". */
export function moneyAccountActivitySubline(
  row: Row,
  timeZone: string,
  now = new Date(),
) {
  const at = new Date(row.effectiveAt)
  let time = ""
  try {
    time = new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone,
    })
      .format(at)
      .replace(/\s/g, " ")
  } catch {
    time = ""
  }
  const day = moneyDateLabel(row.effectiveAt, timeZone, now).replace(
    /^Today, morning$/,
    "Today",
  )
  return [
    row.kind,
    row.note,
    day.startsWith("Today") && time ? `Today, ${time}` : day,
  ]
    .filter(Boolean)
    .join(" · ")
}

/** The read as one answer card: balance now and the latest rows, newest first. */
export function generalMoneyAccountActivityAnswer(
  activity: GeneralMoneyAccountActivity,
  asOf = new Date().toISOString(),
) {
  const money = (value: string) =>
    signedMoney(value, activity.currencyCode || "NGN")
  const lines = activity.rows.map(
    (row) =>
      `${moneyDateLabel(row.effectiveAt, activity.timeZone)}: ${activityAmount(row.amountMinor, activity.currencyCode)} · ${row.title}${row.kind ? ` (${row.kind})` : ""}${row.note ? ` · ${row.note}` : ""}`,
  )
  return {
    id: `money_account_activity_${crypto.randomUUID()}`,
    title: activity.account.slice(0, 160),
    value: money(activity.balanceMinor),
    scope: `Finance Book · ${activity.currencyCode}`,
    asOf,
    summary: activity.rows.length
      ? "Balance now"
      : "Balance now · no transactions yet",
    // For the model: the rows are already on the card; never repeat them.
    detail: `${
      activity.rows.length
        ? `Latest ${activity.rows.length} recorded transactions on ${activity.account}, newest first: ${lines.join("; ")}.`
        : `No recorded transactions on ${activity.account} yet.`
    }${activity.more ? " Older ones are on the account page." : ""} Recorded in your books; not checked against the bank or a cash count.`.slice(
      0,
      1000,
    ),
    accountActivity: activity,
  }
}

/** "show GTBank transactions" with no such account (21m): add one, or see them all. */
export function moneyAccountNotFoundAnswer(
  name: string,
  accounts: string[],
  currencyCode: string,
  asOf = new Date().toISOString(),
) {
  const shown = name.trim().slice(0, 60)
  return {
    id: `money_account_missing_${crypto.randomUUID()}`,
    title: `No ${shown} account`,
    value: "Not found",
    scope: `Finance Book · ${currencyCode}`,
    asOf,
    summary: `None of your accounts is called ${shown}.`,
    detail:
      `None of the business's money accounts is called ${shown}. Its accounts are: ${accounts.slice(0, 20).join(", ") || "none yet"}. Ask which one they meant, or offer to add it.`.slice(
        0,
        1000,
      ),
    chatChoices: [
      { title: "Add account", text: "Create bank account" },
      { title: "All accounts", text: "Show my account balances" },
    ],
  }
}

const words = String.raw`(?:transactions?|activity|history|statement|movements?)`
const stopNames =
  /^(?:my|all|the|any|recent|latest|last|customer|customers|supplier|suppliers|sales?|orders?|staff|stock|inventory|money|account|accounts|bank|expense|expenses)$/i
/** Not an account name: a leftover verb, period or other record type. */
const stopStarts =
  /^(?:show|list|check|see|view|me|all|any|every|recent|latest|last|today'?s?|yesterday'?s?|this|that|my|our|the|payments?|sales?|orders?|customers?|suppliers?|expenses?|stock|staff|bank|money|account|accounts)\b/i

/**
 * The account named in a plain transactions request: "show Main bank
 * transactions", "last transactions in Cash till Yaba", "Main bank history".
 * Undefined for anything else, so other reads keep their owners.
 */
export function moneyAccountTransactionsRequest(text: string) {
  const value = text
    .trim()
    .replace(/[?.!]+$/, "")
    .replace(/\s+/g, " ")
  const name =
    value.match(
      new RegExp(
        String.raw`^(?:please )?(?:(?:show|list|check|see|view)(?: me)? )?(?:the )?(?:(?:last|latest|recent) )?(?:\d{1,2} )?${words} (?:in|on|for|of|from) (?:my |the )?(.+?)(?: account)?$`,
        "i",
      ),
    )?.[1] ??
    value.match(
      new RegExp(
        String.raw`^(?:please )?(?:(?:show|list|check|see|view)(?: me)? )?(?:my |the )?(.+?)(?: account)?(?:'s)? (?:(?:last|latest|recent) )?${words}$`,
        "i",
      ),
    )?.[1]
  const trimmed = name?.trim()
  if (
    !trimmed ||
    trimmed.length > 120 ||
    stopNames.test(trimmed) ||
    stopStarts.test(trimmed) ||
    /\b(?:customer|supplier|staff|order|invoice|product|stock)s?\b/i.test(
      trimmed,
    ) ||
    !/^[\p{L}\p{N}][\p{L}\p{N} .&’'()/-]*$/u.test(trimmed)
  )
    return undefined
  return trimmed
}
