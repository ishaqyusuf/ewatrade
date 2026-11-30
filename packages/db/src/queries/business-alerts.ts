import {
  type BusinessAlertPayloadByType,
  type BusinessAlertType,
  businessActivityMoneySchema,
  businessAlertPath,
  businessAlertTypes,
  presentBusinessAlert,
  stockThresholdCrossed,
} from "@ewatrade/notifications/business-events"
import {
  type ExpoPushMessage,
  isExpoPushToken,
  sendExpoPushMessages,
} from "@ewatrade/notifications/push"
import type { Prisma, PrismaClient } from "../../generated/prisma/client"
import { recordBusinessActivityInTransaction } from "./business-activity/record"
import type { DbClient } from "./types"

/**
 * Phone alerts for storefront activity and stock thresholds.
 *
 * Each alert is one Business Activity event (deduplicated by its source key)
 * whose receipts are written inline for the store's owners, admins and
 * managers. Push delivery runs after commit and never blocks the source
 * command. No scheduled work is involved.
 */

const ALERT_ROLES = ["OWNER", "ADMIN", "MANAGER"] as const
export const BUSINESS_ALERT_PUSH_CHANNEL = "business-alerts"

export type RecordBusinessAlertInput<Type extends BusinessAlertType> = {
  tenantId: string
  storeId: string
  type: Type
  payload: BusinessAlertPayloadByType[Type]
  /** Stable source identity; the same source never alerts twice. */
  source: { kind: string; id: string; action: string }
  origin?: "online" | "pos" | "dashboard" | "native" | "system"
  occurredAt?: Date
}

export type RecordedBusinessAlert = {
  eventId: string
  replay: boolean
  recipients: number
}

/** Call inside the transaction (or right after it) that caused the alert. */
export async function recordBusinessAlertInTransaction<
  Type extends BusinessAlertType,
>(
  tx: Prisma.TransactionClient,
  input: RecordBusinessAlertInput<Type>,
): Promise<RecordedBusinessAlert> {
  const recorded = await recordBusinessActivityInTransaction(tx, {
    tenantId: input.tenantId,
    storeId: input.storeId,
    type: input.type,
    source: input.source,
    actor: { kind: "system" },
    origin: { channel: input.origin ?? "online" },
    occurredAt: (input.occurredAt ?? new Date()).toISOString(),
    payload: input.payload,
  })
  if (recorded.replay)
    return { eventId: recorded.id, replay: true, recipients: 0 }
  const members = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT m.id FROM "Membership" m
    WHERE m."tenantId"=${input.tenantId} AND m.status='ACTIVE'
      AND m.role::text IN ('OWNER','ADMIN','MANAGER')
      AND (m."staffAccessMode"::text <> 'SCOPED' OR m.role::text IN ('OWNER','ADMIN') OR EXISTS (
        SELECT 1 FROM "StaffStoreAssignment" a
        WHERE a."tenantId"=m."tenantId" AND a."membershipId"=m.id
          AND a."storeId"=${input.storeId} AND a.status='ACTIVE'))
    ORDER BY m.id LIMIT 200`
  const occurredAt = input.occurredAt ?? new Date()
  const created = members.length
    ? await tx.businessNotificationReceipt.createMany({
        data: members.map((member) => ({
          tenantId: input.tenantId,
          eventId: recorded.id,
          membershipId: member.id,
          occurredAt,
        })),
        skipDuplicates: true,
      })
    : { count: 0 }
  // Fanout is done here; the gated in-app cadence must never pick it up.
  await tx.businessActivityOutbox.updateMany({
    where: { tenantId: input.tenantId, eventId: recorded.id },
    data: { status: "COMPLETED", completedAt: new Date() },
  })
  return { eventId: recorded.id, replay: false, recipients: created.count }
}

export async function recordBusinessAlert<Type extends BusinessAlertType>(
  db: PrismaClient,
  input: RecordBusinessAlertInput<Type>,
) {
  return db.$transaction((tx) => recordBusinessAlertInTransaction(tx, input))
}

/**
 * "I've paid" on a storefront order. Call inside the transaction that moves a
 * ManualPaymentReport to SUBMITTED (first submission only), then pass the
 * returned eventId to `pushBusinessAlertsSafely` after commit. Returns null
 * when the paid order did not come from the online store.
 */
export async function recordStorefrontPaymentReported(
  tx: Prisma.TransactionClient,
  input: { reportId: string },
): Promise<RecordedBusinessAlert | null> {
  const report = await tx.manualPaymentReport.findUnique({
    where: { id: input.reportId },
    select: {
      id: true,
      status: true,
      payerName: true,
      claimedAmountMinor: true,
      link: {
        select: {
          tenantId: true,
          currencyCode: true,
          order: {
            select: {
              id: true,
              storeId: true,
              orderNumber: true,
              customerName: true,
            },
          },
        },
      },
    },
  })
  if (!report || report.status !== "SUBMITTED") return null
  const order = report.link.order
  const request = await tx.storefrontOrderRequest.findFirst({
    where: { tenantId: report.link.tenantId, confirmedOrderId: order.id },
    select: { id: true, customerName: true },
  })
  if (!request) return null
  const currency = businessActivityMoneySchema.shape.currencyCode.safeParse(
    report.link.currencyCode,
  )
  if (!currency.success) return null
  const currencyCode = currency.data
  return recordBusinessAlertInTransaction(tx, {
    tenantId: report.link.tenantId,
    storeId: order.storeId,
    type: "payment.storefront_reported",
    source: {
      kind: "manual_payment_report",
      id: report.id,
      action: "submitted",
    },
    payload: {
      requestId: request.id,
      orderId: order.id,
      orderNumber: order.orderNumber.slice(0, 240),
      reportId: report.id,
      customerLabel:
        (request.customerName || order.customerName || report.payerName)
          ?.trim()
          .slice(0, 240) || null,
      amount: { minor: String(report.claimedAmountMinor), currencyCode },
    },
  })
}

function pushDevices(db: DbClient) {
  return db.businessPushDevice
}

export async function registerBusinessPushDevice(
  db: DbClient,
  input: { userId: string; token: string; platform: "ios" | "android" },
) {
  const delegate = pushDevices(db)
  if (!isExpoPushToken(input.token))
    return { registered: false as const, reason: "invalid_token" }
  await delegate.upsert({
    where: { token: input.token },
    create: {
      token: input.token,
      userId: input.userId,
      platform: input.platform,
    },
    update: {
      userId: input.userId,
      platform: input.platform,
      lastSeenAt: new Date(),
      disabledAt: null,
    },
  })
  return { registered: true as const }
}

export async function unregisterBusinessPushDevice(
  db: DbClient,
  input: { userId: string; token: string },
) {
  const delegate = pushDevices(db)
  const result = await delegate.updateMany({
    where: { token: input.token, userId: input.userId },
    data: { disabledAt: new Date() },
  })
  return { unregistered: result.count > 0 }
}

/** After commit: push each event to its recipients' registered devices. */
export async function pushBusinessAlerts(
  db: PrismaClient,
  eventIds: readonly string[],
  options: { send?: typeof sendExpoPushMessages } = {},
) {
  const ids = [...new Set(eventIds)].filter(Boolean)
  const delegate = pushDevices(db)
  if (!ids.length) return { sent: 0, failed: 0, skipped: true }
  const events = await db.businessActivityEvent.findMany({
    where: { id: { in: ids }, type: { in: [...businessAlertTypes] } },
    select: {
      id: true,
      tenantId: true,
      type: true,
      payload: true,
      receipts: {
        where: { state: "UNREAD" },
        select: { id: true, membership: { select: { userId: true } } },
      },
    },
  })
  const messages: ExpoPushMessage[] = []
  for (const event of events) {
    const type = event.type as BusinessAlertType
    const userIds = [...new Set(event.receipts.map((r) => r.membership.userId))]
    if (!userIds.length) continue
    const devices = await delegate.findMany({
      where: { userId: { in: userIds }, disabledAt: null },
      select: { token: true, userId: true },
    })
    let copy: { title: string; body: string }
    let url: string | null
    try {
      copy = presentBusinessAlert(type, event.payload)
      url = businessAlertPath(type, event.payload)
    } catch {
      continue
    }
    const receiptByUser = new Map(
      event.receipts.map((r) => [r.membership.userId, r.id]),
    )
    for (const device of devices)
      messages.push({
        to: device.token,
        title: copy.title,
        body: copy.body,
        sound: "default",
        priority: "high",
        channelId: BUSINESS_ALERT_PUSH_CHANNEL,
        data: {
          url,
          type,
          eventId: event.id,
          receiptId: receiptByUser.get(device.userId) ?? null,
          tenantId: event.tenantId,
        },
      })
  }
  if (!messages.length) return { sent: 0, failed: 0, skipped: false }
  const result = await (options.send ?? sendExpoPushMessages)(messages, {
    accessToken: process.env.EXPO_ACCESS_TOKEN ?? null,
  })
  if (result.unregisteredTokens.length)
    await delegate.updateMany({
      where: { token: { in: result.unregisteredTokens } },
      data: { disabledAt: new Date() },
    })
  return { sent: result.sent, failed: result.failed, skipped: false }
}

/** Never let alert delivery fail the command that caused it. */
export async function pushBusinessAlertsSafely(
  db: PrismaClient,
  eventIds: readonly string[],
) {
  try {
    return await pushBusinessAlerts(db, eventIds)
  } catch (error) {
    console.error(
      "business alert push failed",
      error instanceof Error ? error.message : error,
    )
    return { sent: 0, failed: eventIds.length, skipped: false }
  }
}

/**
 * Push events recorded inside a longer transaction once it has committed.
 * Events from a rolled-back transaction never become visible, so they are
 * never pushed. Retries a few times while the source transaction finishes.
 */
export function pushBusinessAlertsAfterCommit(eventIds: readonly string[]) {
  const ids = [...new Set(eventIds)].filter(Boolean)
  if (!ids.length || process.env.NODE_ENV === "test") return
  const delays = [1500, 5000, 20000]
  const attempt = (index: number) => {
    const timer = setTimeout(async () => {
      try {
        const { prisma } = await import("../client")
        const visible = await prisma.businessActivityEvent.findMany({
          where: { id: { in: ids } },
          select: { id: true },
        })
        if (visible.length)
          await pushBusinessAlertsSafely(
            prisma,
            visible.map((row) => row.id),
          )
        else if (index + 1 < delays.length) attempt(index + 1)
      } catch (error) {
        console.error(
          "business alert deferred push failed",
          error instanceof Error ? error.message : error,
        )
      }
    }, delays[index])
    const handle: { unref?: () => void } = timer as never
    handle.unref?.()
  }
  attempt(0)
}

/**
 * Stock alert hook: call right after a write that lowers a Store's available
 * loose stock (on hand minus reserved) for one balance source. Fires at most
 * once per downward crossing: the balance revision is the dedupe key, and a
 * crossing only exists when the level was above before this write.
 * Never throws; a failed alert must not fail the sale.
 */
export async function recordStockThresholdAlertInTransaction(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string
    storeId: string
    balanceSourceId: string
    /** Revision the write produced (dedupe key for this crossing). */
    balanceRevision: number
    productId: string
    availableBefore: string
    availableAfter: string
    origin?: "online" | "pos" | "dashboard" | "native" | "system"
  },
): Promise<RecordedBusinessAlert | null> {
  try {
    const product = await tx.catalogProduct.findFirst({
      where: { id: input.productId, catalogItem: { tenantId: input.tenantId } },
      select: {
        lowStockLevel: true,
        catalogItem: { select: { id: true, name: true, status: true } },
      },
    })
    if (!product || product.catalogItem.status !== "ACTIVE") return null
    const before = Number(input.availableBefore)
    const after = Number(input.availableAfter)
    const lowStockLevel =
      product.lowStockLevel === null ? null : Number(product.lowStockLevel)
    const type = stockThresholdCrossed({ before, after, lowStockLevel })
    if (!type) return null
    const recorded = await recordBusinessAlertInTransaction(tx, {
      tenantId: input.tenantId,
      storeId: input.storeId,
      type,
      origin: input.origin ?? "pos",
      source: {
        kind: "stock_balance_source",
        id: input.balanceSourceId,
        action: `${type}@${input.balanceRevision}`,
      },
      payload: {
        catalogItemId: product.catalogItem.id,
        itemName: product.catalogItem.name.slice(0, 240),
        quantity: Math.max(0, after),
        lowStockLevel,
      },
    })
    if (!recorded.replay) pushBusinessAlertsAfterCommit([recorded.eventId])
    return recorded
  } catch (error) {
    console.error(
      "stock threshold alert failed",
      error instanceof Error ? error.message : error,
    )
    return null
  }
}

// ---- Phone inbox -----------------------------------------------------------

export type BusinessAlertItem = {
  id: string
  eventId: string
  type: BusinessAlertType
  title: string
  body: string
  url: string | null
  storeId: string | null
  occurredAt: string
  read: boolean
}

async function membershipFor(
  db: DbClient,
  viewer: { tenantId: string; userId: string },
) {
  return db.membership.findFirst({
    where: {
      tenantId: viewer.tenantId,
      userId: viewer.userId,
      status: "ACTIVE",
      role: { in: [...ALERT_ROLES] },
    },
    select: { id: true },
  })
}

export async function countMyBusinessAlerts(
  db: DbClient,
  viewer: { tenantId: string; userId: string },
) {
  const member = await membershipFor(db, viewer)
  if (!member) return { unreadCount: 0 }
  const unreadCount = await db.businessNotificationReceipt.count({
    where: {
      tenantId: viewer.tenantId,
      membershipId: member.id,
      state: "UNREAD",
      event: { type: { in: [...businessAlertTypes] } },
    },
  })
  return { unreadCount }
}

export async function listMyBusinessAlerts(
  db: DbClient,
  viewer: { tenantId: string; userId: string },
  input: { cursor?: string | null; limit?: number } = {},
) {
  const member = await membershipFor(db, viewer)
  if (!member)
    return {
      items: [] as BusinessAlertItem[],
      nextCursor: null,
      unreadCount: 0,
    }
  const limit = Math.min(Math.max(input.limit ?? 30, 1), 50)
  const where = {
    tenantId: viewer.tenantId,
    membershipId: member.id,
    state: { in: ["UNREAD", "READ"] as ("UNREAD" | "READ")[] },
    event: { type: { in: [...businessAlertTypes] } },
  }
  const [rows, unreadCount] = await Promise.all([
    db.businessNotificationReceipt.findMany({
      where,
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
      select: {
        id: true,
        state: true,
        occurredAt: true,
        event: {
          select: { id: true, type: true, payload: true, storeId: true },
        },
      },
    }),
    db.businessNotificationReceipt.count({
      where: { ...where, state: { in: ["UNREAD"] } },
    }),
  ])
  const items: BusinessAlertItem[] = []
  for (const row of rows.slice(0, limit)) {
    const type = row.event.type as BusinessAlertType
    try {
      const copy = presentBusinessAlert(type, row.event.payload)
      items.push({
        id: row.id,
        eventId: row.event.id,
        type,
        title: copy.title,
        body: copy.body,
        url: businessAlertPath(type, row.event.payload),
        storeId: row.event.storeId,
        occurredAt: row.occurredAt.toISOString(),
        read: row.state !== "UNREAD",
      })
    } catch {
      // A payload that no longer parses is skipped rather than breaking the list.
    }
  }
  return {
    items,
    nextCursor: rows.length > limit ? (rows[limit - 1]?.id ?? null) : null,
    unreadCount,
  }
}

export async function markMyBusinessAlertsRead(
  db: DbClient,
  viewer: { tenantId: string; userId: string },
  input: { receiptIds?: string[]; all?: boolean; source?: "push" | "list" },
) {
  const member = await membershipFor(db, viewer)
  if (!member) return { changed: 0 }
  const result = await db.businessNotificationReceipt.updateMany({
    where: {
      tenantId: viewer.tenantId,
      membershipId: member.id,
      state: "UNREAD",
      event: { type: { in: [...businessAlertTypes] } },
      ...(input.all ? {} : { id: { in: input.receiptIds ?? [] } }),
    },
    data: { state: "READ", readAt: new Date() },
  })
  return { changed: result.count }
}
