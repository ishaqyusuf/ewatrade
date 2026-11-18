import { expect, test } from "bun:test"
import { moneyDateFact, moneyDateLabel, resolveMoneyDate } from "./money-dates"

// Wed 18 Nov 2026, 10:15 in Lagos (UTC+1).
const now = new Date("2026-11-18T09:15:00.000Z")
const zone = "Africa/Lagos"
const resolve = (text: string) => {
  const fact = moneyDateFact(text)
  if (!fact || fact.kind === "vague") return fact
  return resolveMoneyDate(fact, zone, now)
}

test("plain date words resolve in the Book's time zone", () => {
  expect(resolve("20k sent to Alaja today")).toEqual({
    effectiveAt: now.toISOString(),
  })
  expect(resolve("sent 20k this morning")).toEqual({
    effectiveAt: "2026-11-18T08:00:00.000Z",
  })
  expect(resolve("20k sent to Alaja from Main bank yesterday")).toEqual({
    effectiveAt: "2026-11-17T11:00:00.000Z",
  })
  expect(resolve("date 16 Nov")).toEqual({
    effectiveAt: "2026-11-16T11:00:00.000Z",
  })
  expect(resolve("Nov 16th")).toEqual({
    effectiveAt: "2026-11-16T11:00:00.000Z",
  })
  expect(resolve("move 5k")).toBeUndefined()
  expect(resolve("20 market levy")).toBeUndefined()
})

test("nothing after today; vague dates are left to the model", () => {
  expect(resolve("20k to Alaja from Main bank tomorrow")).toEqual({
    future: true,
  })
  expect(resolve("date 20 Dec")).toEqual({ future: true })
  expect(moneyDateFact("sent 5k last week")).toEqual({ kind: "vague" })
  // Before nine, "this morning" is now, never later today.
  const early = new Date("2026-11-18T06:55:00.000Z")
  expect(resolveMoneyDate({ kind: "morning" }, zone, early)).toEqual({
    effectiveAt: early.toISOString(),
  })
})

test("labels follow the Workshop review copy", () => {
  expect(moneyDateLabel(now.toISOString(), zone, now)).toBe("Today")
  expect(moneyDateLabel("2026-11-18T08:00:00.000Z", zone, now)).toBe(
    "Today, morning",
  )
  expect(moneyDateLabel("2026-11-17T11:00:00.000Z", zone, now)).toBe(
    "Yesterday, 17 Nov",
  )
  expect(moneyDateLabel("2026-11-16T11:00:00.000Z", zone, now)).toBe(
    "Mon 16 Nov",
  )
  expect(moneyDateLabel("2025-11-16T11:00:00.000Z", zone, now)).toBe(
    "16 Nov 2025",
  )
})
