import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { z } from "zod"

/**
 * A recorded balance this entry takes below zero (Workshop 21l / MA12). The
 * server sets it when preparing the draft and drops it when the balance stays
 * at or above zero, so drafts without one keep parsing in older apps.
 * `acknowledged` is "Record anyway" for exactly this account and amount; a
 * different account or amount asks again. Never blocks a write on its own.
 */
export const belowZeroWarningSchema = z
  .object({
    accountId: z.string().trim().min(1).max(128),
    amountMinor: z.number().int().positive().max(100_000_000_000_000),
    /** The recorded balance before this entry, when last read. */
    balanceMinor: z.string().regex(/^-?\d{1,20}$/),
    acknowledged: z.literal(true).optional(),
  })
  .strict()
export type BelowZeroWarning = z.infer<typeof belowZeroWarningSchema>

/**
 * The warning to keep after a fresh balance read: none when the balance stays
 * at or above zero, the acknowledgement only for the same account and amount.
 */
export function nextBelowZeroWarning(
  current: BelowZeroWarning | undefined,
  fresh: { accountId: string; amountMinor: number; balanceMinor: bigint },
): BelowZeroWarning | undefined {
  if (fresh.balanceMinor - BigInt(fresh.amountMinor) >= 0n) return undefined
  const acknowledged =
    current?.acknowledged === true &&
    current.accountId === fresh.accountId &&
    current.amountMinor === fresh.amountMinor
  return {
    accountId: fresh.accountId,
    amountMinor: fresh.amountMinor,
    balanceMinor: String(fresh.balanceMinor),
    ...(acknowledged ? { acknowledged: true as const } : {}),
  }
}

/** Whether a fresh read needs a new Record anyway before this can be saved. */
export function belowZeroNeedsAnswer(
  current: BelowZeroWarning | undefined,
  fresh: { accountId: string; amountMinor: number; balanceMinor: bigint },
) {
  const next = nextBelowZeroWarning(current, fresh)
  return !!next && !next.acknowledged
}

/** "Record anyway" for the account and amount on the draft now. */
export function acknowledgeBelowZero(
  current: BelowZeroWarning | undefined,
  draft: { accountId?: string; amountMinor?: number },
): BelowZeroWarning | undefined {
  if (!draft.accountId || draft.amountMinor === undefined) return current
  return {
    accountId: draft.accountId,
    amountMinor: draft.amountMinor,
    // Read again when the draft is prepared.
    balanceMinor: current?.balanceMinor ?? "0",
    acknowledged: true,
  }
}

export const belowZeroChoices = [
  { label: "Record anyway", text: "Record anyway" },
  { label: "Change account", text: "Change account" },
]
export const isRecordAnywayReply = (text: string) =>
  /^(?:record(?:\s+it)?\s+anyway|yes,?\s+record(?:\s+it)?(?:\s+anyway)?|(?:save|continue)\s+anyway)[.!]?$/i.test(
    text.trim(),
  )
export const isChangeAccountReply = (text: string) =>
  /^(?:change(?:\s+the)?\s+account|(?:use\s+)?(?:another|a\s+different)\s+account)[.!]?$/i.test(
    text.trim(),
  )

/** "−₦3,800.00": a real minus sign, as on the Workshop cards. */
export function signedMoney(minor: bigint | string, currencyCode: string) {
  return formatFinanceMoney(String(minor), currencyCode || "NGN").replace(
    /^-/,
    "−",
  )
}

/** The one warning before the review, worded as in the Workshop scenes. */
export function belowZeroQuestion(
  warning: BelowZeroWarning,
  options: { accountName: string; currencyCode: string; channel?: boolean },
) {
  const balance = BigInt(warning.balanceMinor)
  const has = signedMoney(balance, options.currencyCode)
  const amount = signedMoney(String(warning.amountMinor), options.currencyCode)
  const after = signedMoney(
    balance - BigInt(warning.amountMinor),
    options.currencyCode,
  )
  return {
    question: options.channel
      ? `⚠️ ${options.accountName} has *${has}*.\nTaking out ${amount} leaves it at *${after}*.\n\nReply *Record anyway* or *Change account*.`
      : `${options.accountName} would go below zero. It has ${has}. Taking out ${amount} leaves ${after}.`,
    choices: belowZeroChoices,
  }
}

/** The short line a review keeps after Record anyway. */
export function belowZeroReviewLine(
  warning: BelowZeroWarning,
  accountName: string,
  currencyCode: string,
) {
  return `⚠️ Below zero: ${accountName} goes to ${signedMoney(
    BigInt(warning.balanceMinor) - BigInt(warning.amountMinor),
    currencyCode,
  )}`
}
