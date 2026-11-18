import { z } from "zod"
import { moneyDateLabel } from "./money-dates"

/**
 * Where a money draft came from when a bank receipt was read in chat
 * (Workshop 21o–21t). Display facts only: the draft's own fields stay the
 * reviewed values. Omitted for typed drafts, so older apps keep parsing them.
 */
export const receiptSourceSchema = z
  .object({
    /** The receipt photo or PDF in this chat, shown as the review thumbnail. */
    attachmentId: z.string().trim().min(1).max(128),
    /** The caption sent with it added or changed facts. */
    caption: z.literal(true).optional(),
    /** The receipt's own time, kept only when the caption changed the day. */
    receiptAt: z.iso.datetime().optional(),
    /** The receipt's amount, kept only when the caption's amount was chosen. */
    receiptAmountMinor: z
      .number()
      .int()
      .positive()
      .max(100_000_000_000_000)
      .optional(),
    /** The printed other side: "ALAJA BABATUNDE". */
    party: z.string().trim().min(1).max(160).optional(),
    /** Its bank and masked number: "Zenith ··2210". Never the full number. */
    account: z.string().trim().min(1).max(80).optional(),
  })
  .strict()
export type ReceiptSource = z.infer<typeof receiptSourceSchema>

/** "Read from the receipt." or "Read from the receipt and your caption." */
export function receiptSourceLine(source: Pick<ReceiptSource, "caption">) {
  return source.caption
    ? "Read from the receipt and your caption."
    : "Read from the receipt."
}

/** "8:42 am" in the Book's time zone. */
function clock(iso: string, timeZone: string) {
  const at = new Date(iso)
  const format = (zone: string) =>
    new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: zone,
    })
      .format(at)
      .replace(/\s*([ap])\.?m\.?$/i, " $1m")
      .toLowerCase()
  try {
    return format(timeZone)
  } catch {
    return format("UTC")
  }
}

/** "Today, 8:42 am" or "Yesterday, 17 Nov, 8:42 am": a printed receipt time. */
export function receiptTimeLabel(iso: string, timeZone: string, now?: Date) {
  const day = moneyDateLabel(iso, timeZone, now)
  return day === "Date pending"
    ? day
    : `${day.replace(/, morning$/, "")}, ${clock(iso, timeZone)}`
}

/**
 * The review's date: the receipt's time when the date came from it, else the
 * plain day. `receipt` is "Receipt says Today, 8:42 am" only when the caption
 * moved it to another day.
 */
export function receiptDate(
  source: Pick<ReceiptSource, "receiptAt"> | undefined,
  effectiveAt: string,
  timeZone: string,
  now?: Date,
): { value: string; receipt?: string } {
  if (!source) return { value: moneyDateLabel(effectiveAt, timeZone, now) }
  if (!source.receiptAt)
    return { value: receiptTimeLabel(effectiveAt, timeZone, now) }
  const value = moneyDateLabel(effectiveAt, timeZone, now)
  return value === moneyDateLabel(source.receiptAt, timeZone, now)
    ? { value }
    : {
        value,
        receipt: `Receipt says ${receiptTimeLabel(source.receiptAt, timeZone, now)}`,
      }
}

const title = (value: string) =>
  value
    .toLocaleLowerCase()
    .replace(
      /(^|[\s'’-])(\p{L})/gu,
      (_, gap: string, letter: string) => `${gap}${letter.toLocaleUpperCase()}`,
    )

/** "Zenith ··2210" from a printed bank and (masked or full) number. */
export function receiptAccountLabel(
  bank: string | null | undefined,
  account: string | null | undefined,
) {
  // Only digits printed after a mask are the number's end: "101****678" → ··678.
  const printed = account ?? ""
  const tail = /[*•#xX]/.test(printed)
    ? (printed.split(/[*•#xX]+/).at(-1) ?? "")
    : printed
  const digits = tail.match(/\d/g) ?? []
  const last = digits.length >= 3 ? `··${digits.slice(-4).join("")}` : ""
  const name = (bank ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(
      /\s+(?:bank|plc|limited|ltd|mfb|microfinance(?:\s+bank)?)\b.*$/i,
      "",
    )
  const shown = /[a-z]/.test(name) ? name : title(name)
  return [shown, last].filter(Boolean).join(" ").slice(0, 80) || undefined
}

/** "ALAJA BABATUNDE" → "Alaja Babatunde"; mixed-case names stay as printed. */
export function readableReceiptName(value: string | null | undefined) {
  const name = (value ?? "").replace(/\s+/g, " ").trim()
  if (!name) return undefined
  return (/[a-z]/.test(name) ? name : title(name)).slice(0, 160)
}
