import { expect, test } from "bun:test"
import {
  salesWindows,
  timeLabel,
} from "../components/mobile/dashboard/green-till-home-model"
import {
  ledgerDayHeaders,
  ledgerDayPositions,
} from "../components/mobile/orders/orders-ledger-model"
import {
  reportPeriodRange,
  reportPeriodWindow,
} from "../components/mobile/report-periods"
import {
  calendarWindow,
  calendarZone,
  dateKeyFormatter,
  orderFilterStart,
} from "./business-calendar"

const zone = "Africa/Lagos"
const dayKey = dateKeyFormatter(zone)
const now = new Date("2026-11-15T23:05:00Z")
const midnight = new Date("2026-11-15T23:00:00Z")

test("Home, Orders and Reports roll into Monday at Lagos midnight", () => {
  const day = dayKey(now)
  expect(day).toBe("2026-11-16")
  expect(timeLabel(now, zone)).toBe("00:05")
  expect(salesWindows(now, zone).today.createdAfter).toEqual(midnight)
  expect(salesWindows(now, zone).yesterday.createdBefore).toEqual(midnight)
  expect(orderFilterStart("today", day, zone)).toEqual(midnight)
  expect(orderFilterStart("7_days", day, zone)).toEqual(
    new Date("2026-11-09T23:00:00Z"),
  )
  expect(orderFilterStart("30_days", day, zone)).toEqual(
    new Date("2026-10-17T23:00:00Z"),
  )
  expect(orderFilterStart("all", day, zone)).toBeUndefined()
  expect(reportPeriodWindow("week", now, zone)?.after).toEqual(midnight)
  expect(reportPeriodRange("week", now, zone)).toBe("Mon 16 Nov")
})

test("order groups, labels and continuation totals split on business midnight", () => {
  const order = {
    id: "a",
    createdAt: now,
    totalMinor: 100,
    currencyCode: "NGN",
    balanceDueMinor: 0,
    status: "COMPLETED",
  }
  const orders = [
    order,
    { ...order, id: "b", createdAt: midnight },
    { ...order, id: "c", createdAt: new Date(+midnight - 1) },
  ]
  const headers = ledgerDayHeaders(orders, dayKey, dayKey(now))
  expect(headers.get("a")).toMatchObject({ count: 2, label: "Today" })
  expect(headers.get("c")).toMatchObject({ count: 1, label: "Yesterday" })
  expect(ledgerDayPositions(orders, dayKey).get("b")).toEqual({
    first: false,
    last: true,
  })
  expect(
    calendarWindow(dayKey(new Date(+midnight - 1)), zone).createdBefore,
  ).toEqual(midnight)
})

test("calendar days can span 23 or 25 hours and unsupported zones keep the device fallback", () => {
  for (const [day, hours] of [
    ["2026-03-29", 23],
    ["2026-10-25", 25],
  ] as const) {
    const { createdAfter, createdBefore } = calendarWindow(day, "Europe/London")
    expect(+createdBefore - +createdAfter).toBe(hours * 3600000)
  }
  expect(calendarZone("Bad/Zone")).toBe(calendarZone())
})
