import { businessDayStart, shiftDayKey } from "@ewatrade/utils/business-day"

export function calendarZone(zone?: string | null) {
  if (zone) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: zone })
      return zone
    } catch {
      // A legacy session or unsupported zone keeps the device calendar.
    }
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
}

// Native ICU locale date separators and field order vary across platforms.
export function dateKeyFormatter(timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
  return (instant: Date | string) => {
    const parts = formatter.formatToParts(new Date(instant))
    const field = (type: string) => parts.find((p) => p.type === type)?.value
    return `${field("year")}-${field("month")}-${field("day")}`
  }
}

export function calendarWindow(day: string, timeZone: string) {
  return {
    createdAfter: businessDayStart(day, timeZone),
    createdBefore: businessDayStart(shiftDayKey(day, 1), timeZone),
  }
}

export function orderFilterStart(
  filter: "all" | "today" | "7_days" | "30_days",
  day: string,
  timeZone: string,
) {
  if (filter === "all") return undefined
  return businessDayStart(
    shiftDayKey(day, filter === "7_days" ? -6 : filter === "30_days" ? -29 : 0),
    timeZone,
  )
}
