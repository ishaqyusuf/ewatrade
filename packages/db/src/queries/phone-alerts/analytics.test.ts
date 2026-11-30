import { expect, test } from "bun:test"
import { businessAlertTypes } from "@ewatrade/notifications/business-events"
import { storefrontMerchantAlertEventOf } from "../storefront-merchant-alerts"
import { shapePhoneAlertAnalytics } from "./analytics"

const row = (
  over: Partial<Parameters<typeof shapePhoneAlertAnalytics>[0]["rows"][0]>,
) => ({
  date: "2026-11-30",
  type: "inventory.low_stock",
  tenantId: "t1",
  alerts: 1,
  recipients: 2,
  read: 1,
  pushSent: 2,
  pushFailed: 0,
  pushSkipped: 0,
  opened: 1,
  ...over,
})

test("analytics rolls rows up into the Oversight contract", () => {
  const result = shapePhoneAlertAnalytics({
    days: 7,
    now: new Date("2026-11-30T15:00:00Z"),
    rows: [
      row({}),
      row({ date: "2026-11-28", tenantId: "t2", alerts: 3, pushSent: 1 }),
      row({
        type: "request.storefront_reminder",
        pushSent: 0,
        pushFailed: 1,
        pushSkipped: 2,
        opened: 0,
      }),
      // Outside the period: still counted in totals, but no daily row.
      row({ date: "2026-11-01", tenantId: "t3", alerts: 1 }),
    ],
    devices: { active: 3, ios: 1, android: 2, disabled: 1 },
    businessNames: new Map([
      ["t1", "Ada Stores"],
      ["t2", "Bola Mart"],
    ]),
    pushUnitCostUsd: 0.001,
  })
  expect(Object.keys(result)).toEqual([
    "period",
    "totals",
    "daily",
    "byType",
    "devices",
    "topBusinesses",
  ])
  expect(result.period).toEqual({
    days: 7,
    from: "2026-11-24",
    to: "2026-11-30",
  })
  expect(result.totals).toEqual({
    alerts: 6,
    recipients: 8,
    pushSent: 5,
    pushFailed: 1,
    pushSkipped: 2,
    opened: 3,
    read: 4,
    estimatedCostUsd: 0.005,
  })
  expect(result.daily).toHaveLength(7)
  expect(result.daily.at(-1)).toEqual({
    date: "2026-11-30",
    alerts: 2,
    pushSent: 2,
    opened: 1,
  })
  expect(result.daily.find((day) => day.date === "2026-11-28")).toEqual({
    date: "2026-11-28",
    alerts: 3,
    pushSent: 1,
    opened: 1,
  })
  expect(result.byType.map((entry) => entry.type)).toEqual([
    ...businessAlertTypes,
  ])
  expect(
    result.byType.find((entry) => entry.type === "request.storefront_reminder"),
  ).toEqual({
    type: "request.storefront_reminder",
    alerts: 1,
    pushSent: 0,
    pushFailed: 1,
    opened: 0,
    read: 1,
  })
  expect(result.topBusinesses).toEqual([
    { tenantId: "t2", name: "Bola Mart", alerts: 3, pushSent: 1, opened: 1 },
    { tenantId: "t1", name: "Ada Stores", alerts: 2, pushSent: 2, opened: 1 },
    { tenantId: "t3", name: "t3", alerts: 1, pushSent: 2, opened: 1 },
  ])
})

test("top businesses are capped at ten and cost is zero when push is free", () => {
  const result = shapePhoneAlertAnalytics({
    days: 30,
    now: new Date("2026-11-30T00:00:00Z"),
    rows: Array.from({ length: 12 }, (_, index) =>
      row({ tenantId: `t${index}`, alerts: index + 1 }),
    ),
    devices: { active: 0, ios: 0, android: 0, disabled: 0 },
    businessNames: new Map(),
    pushUnitCostUsd: 0,
  })
  expect(result.topBusinesses).toHaveLength(10)
  expect(result.topBusinesses[0]?.tenantId).toBe("t11")
  expect(result.totals.estimatedCostUsd).toBe(0)
  expect(result.daily).toHaveLength(30)
})

test("reminder rows become still-waiting alerts, not new requests", () => {
  expect(storefrontMerchantAlertEventOf("order-request:r1:reminder")).toBe(
    "reminder",
  )
  expect(storefrontMerchantAlertEventOf("service-request:s1:reminder")).toBe(
    "reminder",
  )
  expect(storefrontMerchantAlertEventOf("order-request:r1:reply:m1")).toBe(
    "reply",
  )
  expect(storefrontMerchantAlertEventOf("order-request:r1:new")).toBe("new")
})
