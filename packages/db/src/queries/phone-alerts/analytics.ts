import { businessAlertTypes } from "@ewatrade/notifications/business-events"
import { Prisma } from "../../../generated/prisma/client"
import type { DbClient } from "../types"
import { phoneAlertPolicyForEnforcement } from "./policy"

export const phoneAlertAnalyticsPeriods = [7, 30, 90] as const
export type PhoneAlertAnalyticsDays =
  (typeof phoneAlertAnalyticsPeriods)[number]

/** Per (day, type, business) counts; the shaper rolls them up. */
export type PhoneAlertAnalyticsRow = {
  date: string
  type: string
  tenantId: string
  alerts: number
  recipients: number
  read: number
  pushSent: number
  pushFailed: number
  pushSkipped: number
  opened: number
}

export type PhoneAlertAnalytics = {
  period: { days: number; from: string; to: string }
  totals: {
    alerts: number
    recipients: number
    pushSent: number
    pushFailed: number
    pushSkipped: number
    opened: number
    read: number
    estimatedCostUsd: number
  }
  daily: { date: string; alerts: number; pushSent: number; opened: number }[]
  byType: {
    type: string
    alerts: number
    pushSent: number
    pushFailed: number
    opened: number
    read: number
  }[]
  devices: { active: number; ios: number; android: number; disabled: number }
  topBusinesses: {
    tenantId: string
    name: string
    alerts: number
    pushSent: number
    opened: number
  }[]
}

const day = (date: Date) => date.toISOString().slice(0, 10)

export function phoneAlertPeriod(days: number, now = new Date()) {
  const to = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  )
  const from = new Date(to.getTime() - (days - 1) * 86_400_000)
  return { from, to }
}

/** Pure roll-up of the per-day rows into the Oversight analytics contract. */
export function shapePhoneAlertAnalytics(input: {
  days: number
  now?: Date
  rows: PhoneAlertAnalyticsRow[]
  devices: PhoneAlertAnalytics["devices"]
  businessNames: Map<string, string>
  pushUnitCostUsd: number
}): PhoneAlertAnalytics {
  const { from, to } = phoneAlertPeriod(input.days, input.now)
  const totals = {
    alerts: 0,
    recipients: 0,
    pushSent: 0,
    pushFailed: 0,
    pushSkipped: 0,
    opened: 0,
    read: 0,
    estimatedCostUsd: 0,
  }
  const daily = new Map<string, PhoneAlertAnalytics["daily"][number]>()
  for (let time = from.getTime(); time <= to.getTime(); time += 86_400_000) {
    const date = day(new Date(time))
    daily.set(date, { date, alerts: 0, pushSent: 0, opened: 0 })
  }
  const byType = new Map<string, PhoneAlertAnalytics["byType"][number]>(
    businessAlertTypes.map((type) => [
      type,
      { type, alerts: 0, pushSent: 0, pushFailed: 0, opened: 0, read: 0 },
    ]),
  )
  const businesses = new Map<
    string,
    { alerts: number; pushSent: number; opened: number }
  >()
  for (const row of input.rows) {
    totals.alerts += row.alerts
    totals.recipients += row.recipients
    totals.pushSent += row.pushSent
    totals.pushFailed += row.pushFailed
    totals.pushSkipped += row.pushSkipped
    totals.opened += row.opened
    totals.read += row.read
    const dayRow = daily.get(row.date)
    if (dayRow) {
      dayRow.alerts += row.alerts
      dayRow.pushSent += row.pushSent
      dayRow.opened += row.opened
    }
    const typeRow = byType.get(row.type) ?? {
      type: row.type,
      alerts: 0,
      pushSent: 0,
      pushFailed: 0,
      opened: 0,
      read: 0,
    }
    typeRow.alerts += row.alerts
    typeRow.pushSent += row.pushSent
    typeRow.pushFailed += row.pushFailed
    typeRow.opened += row.opened
    typeRow.read += row.read
    byType.set(row.type, typeRow)
    const business = businesses.get(row.tenantId) ?? {
      alerts: 0,
      pushSent: 0,
      opened: 0,
    }
    business.alerts += row.alerts
    business.pushSent += row.pushSent
    business.opened += row.opened
    businesses.set(row.tenantId, business)
  }
  totals.estimatedCostUsd =
    Math.round(totals.pushSent * input.pushUnitCostUsd * 1e6) / 1e6
  return {
    period: { days: input.days, from: day(from), to: day(to) },
    totals,
    daily: [...daily.values()],
    byType: [...byType.values()],
    devices: input.devices,
    topBusinesses: [...businesses.entries()]
      .sort(
        ([idA, a], [idB, b]) =>
          b.alerts - a.alerts ||
          b.pushSent - a.pushSent ||
          (idA < idB ? -1 : 1),
      )
      .slice(0, 10)
      .map(([tenantId, counts]) => ({
        tenantId,
        name: input.businessNames.get(tenantId) ?? tenantId,
        ...counts,
      })),
  }
}

export async function phoneAlertAnalytics(
  db: DbClient,
  days: PhoneAlertAnalyticsDays,
  now = new Date(),
): Promise<PhoneAlertAnalytics> {
  const { from } = phoneAlertPeriod(days, now)
  const types = Prisma.join([...businessAlertTypes])
  const [rows, deviceRows, policy] = await Promise.all([
    db.$queryRaw<PhoneAlertAnalyticsRow[]>(Prisma.sql`
      WITH events AS (
        SELECT e.id, e."tenantId", e.type,
          to_char(e."recordedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date
        FROM "BusinessActivityEvent" e
        WHERE e.type IN (${types}) AND e."recordedAt" >= ${from}
      ), receipts AS (
        SELECT r."eventId", COUNT(*)::int AS recipients,
          COUNT(*) FILTER (WHERE r."readAt" IS NOT NULL)::int AS read
        FROM "BusinessNotificationReceipt" r
        JOIN events ev ON ev."tenantId" = r."tenantId" AND ev.id = r."eventId"
        GROUP BY r."eventId"
      ), deliveries AS (
        SELECT d."eventId",
          COUNT(*) FILTER (WHERE d.status = 'SENT')::int AS "pushSent",
          COUNT(*) FILTER (WHERE d.status IN ('FAILED','UNREGISTERED'))::int AS "pushFailed",
          COUNT(*) FILTER (WHERE d.status = 'SKIPPED')::int AS "pushSkipped",
          COUNT(*) FILTER (WHERE d."openedAt" IS NOT NULL)::int AS opened
        FROM "BusinessPushDelivery" d JOIN events ev ON ev.id = d."eventId"
        GROUP BY d."eventId"
      )
      SELECT ev.date, ev.type, ev."tenantId",
        COUNT(*)::int AS alerts,
        COALESCE(SUM(r.recipients), 0)::int AS recipients,
        COALESCE(SUM(r.read), 0)::int AS read,
        COALESCE(SUM(d."pushSent"), 0)::int AS "pushSent",
        COALESCE(SUM(d."pushFailed"), 0)::int AS "pushFailed",
        COALESCE(SUM(d."pushSkipped"), 0)::int AS "pushSkipped",
        COALESCE(SUM(d.opened), 0)::int AS opened
      FROM events ev
      LEFT JOIN receipts r ON r."eventId" = ev.id
      LEFT JOIN deliveries d ON d."eventId" = ev.id
      GROUP BY ev.date, ev.type, ev."tenantId"
    `),
    db.$queryRaw<
      { active: number; ios: number; android: number; disabled: number }[]
    >`
      SELECT COUNT(*) FILTER (WHERE "disabledAt" IS NULL)::int AS active,
        COUNT(*) FILTER (WHERE "disabledAt" IS NULL AND platform = 'ios')::int AS ios,
        COUNT(*) FILTER (WHERE "disabledAt" IS NULL AND platform = 'android')::int AS android,
        COUNT(*) FILTER (WHERE "disabledAt" IS NOT NULL)::int AS disabled
      FROM "BusinessPushDevice"`,
    phoneAlertPolicyForEnforcement(db),
  ])
  const tenantIds = [...new Set(rows.map((row) => row.tenantId))]
  const tenants = tenantIds.length
    ? await db.tenant.findMany({
        where: { id: { in: tenantIds } },
        select: { id: true, name: true },
      })
    : []
  return shapePhoneAlertAnalytics({
    days,
    now,
    rows,
    devices: deviceRows[0] ?? { active: 0, ios: 0, android: 0, disabled: 0 },
    businessNames: new Map(tenants.map((tenant) => [tenant.id, tenant.name])),
    pushUnitCostUsd: policy.pushUnitCostUsd,
  })
}
