/**
 * Plain-word dates for money already moved: none = now, "today", "this
 * morning", "yesterday", "16 Nov". Resolved in the Book's time zone; nothing
 * after today.
 */
export type MoneyDateFact =
  | { kind: "today" }
  | { kind: "morning" }
  | { kind: "yesterday" }
  | { kind: "day"; month: number; day: number }
  | { kind: "future" }
  /** "last week", "2 days ago": left to the model, which knows the calendar. */
  | { kind: "vague" }

/** "This morning" is shown as "Today, morning" and saved at this local hour. */
export const MONEY_MORNING_HOUR = 9
/** "Yesterday" and a named day are saved at local noon. */
const DAY_HOUR = 12

const months = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
]
const monthWord = String.raw`(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?`

export function moneyDateFact(text: string): MoneyDateFact | undefined {
  if (
    /\b(?:tomorrow|tmrw|next\s+(?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|later\s+today|tonight)\b/i.test(
      text,
    )
  )
    return { kind: "future" }
  if (/\byesterday\b/i.test(text)) return { kind: "yesterday" }
  if (/\bthis\s+morning\b/i.test(text)) return { kind: "morning" }
  if (
    /\b(?:last\s+(?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|\d+\s+days?\s+ago|day\s+before\s+yesterday)\b/i.test(
      text,
    )
  )
    return { kind: "vague" }
  const dayFirst = text.match(
    new RegExp(
      String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?${monthWord}(?![a-z])`,
      "i",
    ),
  )
  const monthFirst = text.match(
    new RegExp(String.raw`\b${monthWord}\s+(\d{1,2})(?:st|nd|rd|th)?\b`, "i"),
  )
  const day = Number(dayFirst?.[1] ?? monthFirst?.[2])
  const month = months.indexOf(
    (dayFirst?.[2] ?? monthFirst?.[1] ?? "").toLowerCase().slice(0, 3),
  )
  if (month >= 0 && day >= 1 && day <= 31)
    return { kind: "day", month: month + 1, day }
  if (/\btoday\b/i.test(text)) return { kind: "today" }
  return undefined
}

type LocalParts = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

function localParts(at: Date, timeZone: string): LocalParts {
  let parts: Intl.DateTimeFormatPart[]
  const options: Intl.DateTimeFormatOptions = {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }
  try {
    parts = new Intl.DateTimeFormat("en-GB", {
      ...options,
      timeZone,
    }).formatToParts(at)
  } catch {
    parts = new Intl.DateTimeFormat("en-GB", {
      ...options,
      timeZone: "UTC",
    }).formatToParts(at)
  }
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0)
  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour: value("hour") % 24,
    minute: value("minute"),
    second: value("second"),
  }
}

/** The instant a local wall-clock time names in `timeZone`. */
function zonedInstant(
  local: Omit<LocalParts, "second" | "minute"> & { minute?: number },
  timeZone: string,
) {
  const wall = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute ?? 0,
  )
  let guess = wall
  for (let i = 0; i < 2; i++) {
    const seen = localParts(new Date(guess), timeZone)
    const shown = Date.UTC(
      seen.year,
      seen.month - 1,
      seen.day,
      seen.hour,
      seen.minute,
    )
    guess += wall - shown
  }
  return new Date(guess)
}

/** The local calendar day `offset` days from `at`'s local day. */
function shiftedDay(at: Date, timeZone: string, offset: number) {
  const today = localParts(at, timeZone)
  const shifted = new Date(Date.UTC(today.year, today.month - 1, today.day))
  shifted.setUTCDate(shifted.getUTCDate() + offset)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  }
}

/** An ISO instant for a date word, or `future` for anything after now. */
export function resolveMoneyDate(
  fact: Exclude<MoneyDateFact, { kind: "vague" }>,
  timeZone: string,
  now = new Date(),
): { effectiveAt: string } | { future: true } {
  switch (fact.kind) {
    case "future":
      return { future: true }
    case "today":
      return { effectiveAt: now.toISOString() }
    case "morning": {
      const morning = zonedInstant(
        { ...shiftedDay(now, timeZone, 0), hour: MONEY_MORNING_HOUR },
        timeZone,
      )
      // Before nine it is still "this morning": use now, never the future.
      return {
        effectiveAt: (morning > now ? now : morning).toISOString(),
      }
    }
    case "yesterday":
      return {
        effectiveAt: zonedInstant(
          { ...shiftedDay(now, timeZone, -1), hour: DAY_HOUR },
          timeZone,
        ).toISOString(),
      }
    case "day": {
      const { year } = localParts(now, timeZone)
      const at = zonedInstant(
        { year, month: fact.month, day: fact.day, hour: DAY_HOUR },
        timeZone,
      )
      const today = shiftedDay(now, timeZone, 0)
      const isToday = fact.month === today.month && fact.day === today.day
      if (isToday) return { effectiveAt: now.toISOString() }
      return at > now ? { future: true } : { effectiveAt: at.toISOString() }
    }
  }
}

const sameDay = (
  a: { year: number; month: number; day: number },
  b: { year: number; month: number; day: number },
) => a.year === b.year && a.month === b.month && a.day === b.day

/**
 * "Today", "Today, morning", "Yesterday, 17 Nov", "Mon 16 Nov" or
 * "16 Nov 2025", in the Book's time zone.
 */
export function moneyDateLabel(
  iso: string,
  timeZone: string,
  now = new Date(),
) {
  const at = new Date(iso)
  if (!Number.isFinite(at.getTime())) return "Date pending"
  const local = localParts(at, timeZone)
  const zone = (() => {
    try {
      new Intl.DateTimeFormat("en-GB", { timeZone })
      return timeZone
    } catch {
      return "UTC"
    }
  })()
  const short = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", { ...options, timeZone: zone })
      .format(at)
      .replace(/,/g, "")
  if (sameDay(local, shiftedDay(now, timeZone, 0)))
    return local.hour === MONEY_MORNING_HOUR &&
      local.minute === 0 &&
      local.second === 0
      ? "Today, morning"
      : "Today"
  if (sameDay(local, shiftedDay(now, timeZone, -1)))
    return `Yesterday, ${short({ day: "numeric", month: "short" })}`
  if (local.year === localParts(now, timeZone).year)
    return short({ weekday: "short", day: "numeric", month: "short" })
  return short({ day: "numeric", month: "short", year: "numeric" })
}
