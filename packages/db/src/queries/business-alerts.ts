import { createHash } from "node:crypto"
import {
  type BusinessAlertPayloadByType,
  type BusinessAlertType,
  type PhoneAlertDecision,
  businessActivityMoneySchema,
  businessAlertPath,
  businessAlertTypes,
  phoneAlertDecision,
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
import { phoneAlertPolicyForEnforcement } from "./phone-alerts/policy"
import type { DbClient } from "./types"

/**
 * Phone alerts for storefront activity and stock thresholds.
 *
 * Each alert is one Business Activity event (deduplicated by its source key)
 * whose receipts are written inline for the store's owners, admins and
 * managers. The Oversight phone alert policy decides whether an alert is
 * recorded and whether it is pushed. Pushes run after commit and are logged
 * per device in BusinessPushDelivery; a sweep in the scheduled cadence pushes
 * anything a request did not.
 */

const ALERT_ROLES = ["OWNER", "ADMIN", "MANAGER"] as const
export const BUSINESS_ALERT_PUSH_CHANNEL = "business-alerts"
/** Sweep window: older unpushed alerts are stale and stay in-app only. */
const SWEEP_WINDOW_MS = 60 * 60_000
/** Leave the request that recorded an alert time to push it itself. */
const SWEEP_GRACE_MS = 30_000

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

export type RecordedBusinessAlert =
  | { eventId: string; replay: boolean; recipients: number; skipped: null }
  | {
      eventId: null
      replay: false
      recipients: 0
      skipped: Extract<PhoneAlertDecision, { record: false }>["reason"]
    }

/** The event to push after commit: new, not replayed, not skipped by policy. */
export function newBusinessAlertEventId(
  recorded: RecordedBusinessAlert | null,
): string | null {
  return recorded && !recorded.replay ? recorded.eventId : null
}

// Events recorded inside a caller's transaction, keyed by that transaction
// client, so the owner of the transaction can push them once it commits.
const notedAlertEvents = new WeakMap<object, Set<string>>()

function noteAlertEvent(tx: object, eventId: string) {
  const ids = notedAlertEvents.get(tx) ?? new Set<string>()
  ids.add(eventId)
  notedAlertEvents.set(tx, ids)
}

export function takeNotedBusinessAlertEvents(tx: object): string[] {
  const ids = notedAlertEvents.get(tx)
  notedAlertEvents.delete(tx)
  return ids ? [...ids] : []
}

/**
 * For a command that owns its transaction: `track(tx)` inside, then
 * `await flush()` after commit pushes every alert recorded in it (awaited,
 * never throws). Alerts from a rolled-back transaction are never flushed.
 */
export function businessAlertPushScope(db: PrismaClient) {
  const txs: object[] = []
  return {
    track<T extends object>(tx: T): T {
      txs.push(tx)
      return tx
    },
    async flush() {
      const ids = txs.flatMap(takeNotedBusinessAlertEvents)
      if (ids.length) await pushBusinessAlertsSafely(db, ids)
    },
  }
}

/** Call inside the transaction (or right after it) that caused the alert. */
export async function recordBusinessAlertInTransaction<
  Type extends BusinessAlertType,
>(
  tx: Prisma.TransactionClient,
  input: RecordBusinessAlertInput<Type>,
): Promise<RecordedBusinessAlert> {
  const decision = phoneAlertDecision(
    await phoneAlertPolicyForEnforcement(tx),
    { tenantId: input.tenantId, type: input.type },
  )
  if (!decision.record)
    return {
      eventId: null,
      replay: false,
      recipients: 0,
      skipped: decision.reason,
    }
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
    return { eventId: recorded.id, replay: true, recipients: 0, skipped: null }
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
  noteAlertEvent(tx, recorded.id)
  return {
    eventId: recorded.id,
    replay: false,
    recipients: created.count,
    skipped: null,
  }
}

export async function recordBusinessAlert<Type extends BusinessAlertType>(
  db: PrismaClient,
  input: RecordBusinessAlertInput<Type>,
) {
  return db.$transaction((tx) => recordBusinessAlertInTransaction(tx, input))
}

/**
 * "I've paid" on any order. Call inside the transaction that moves a
 * ManualPaymentReport to SUBMITTED (first submission only), then push the
 * returned event after commit. `requestId` is set when the order came from the
 * online store, so the alert opens the website request; otherwise the order.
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
      requestId: request?.id ?? null,
      orderId: order.id,
      orderNumber: order.orderNumber.slice(0, 240),
      reportId: report.id,
      customerLabel:
        (request?.customerName || order.customerName || report.payerName)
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

/** Delivery rows store a hash, never the push token itself. */
export function businessPushTokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex")
}

export type BusinessAlertPushResult = {
  sent: number
  failed: number
  skipped: number
}

/**
 * After commit: push each event to its unread recipients' registered devices.
 * Each (event, device) pair is claimed in BusinessPushDelivery before sending,
 * so a retry or the sweep never pushes it twice. When the policy has push off
 * (or no longer allows the alert), the pairs are logged SKIPPED instead.
 */
export async function pushBusinessAlerts(
  db: PrismaClient,
  eventIds: readonly string[],
  options: { send?: typeof sendExpoPushMessages } = {},
): Promise<BusinessAlertPushResult> {
  const ids = [...new Set(eventIds)].filter(Boolean)
  const result: BusinessAlertPushResult = { sent: 0, failed: 0, skipped: 0 }
  if (!ids.length) return result
  const policy = await phoneAlertPolicyForEnforcement(db)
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
  const deliveryIds: string[] = []
  for (const event of events) {
    const type = event.type as BusinessAlertType
    const userIds = [...new Set(event.receipts.map((r) => r.membership.userId))]
    if (!userIds.length) continue
    let copy: { title: string; body: string }
    let url: string | null
    try {
      copy = presentBusinessAlert(type, event.payload)
      url = businessAlertPath(type, event.payload)
    } catch {
      continue
    }
    const devices = await pushDevices(db).findMany({
      where: { userId: { in: userIds }, disabledAt: null },
      select: { token: true, userId: true, platform: true },
    })
    if (!devices.length) continue
    const pushOff =
      !policy.pushEnabled ||
      !phoneAlertDecision(policy, { tenantId: event.tenantId, type }).record
    const byHash = new Map(
      devices.map((device) => [businessPushTokenHash(device.token), device]),
    )
    const claimed = await db.businessPushDelivery.createManyAndReturn({
      data: [...byHash].map(([tokenHash, device]) => ({
        tenantId: event.tenantId,
        eventId: event.id,
        type,
        userId: device.userId,
        platform: device.platform,
        tokenHash,
        // Claimed as FAILED; only a confirmed ticket turns it into SENT.
        status: pushOff ? ("SKIPPED" as const) : ("FAILED" as const),
        skipReason: pushOff ? "policy_push_off" : null,
      })),
      skipDuplicates: true,
      select: { id: true, tokenHash: true },
    })
    if (pushOff) {
      result.skipped += claimed.length
      continue
    }
    const receiptByUser = new Map(
      event.receipts.map((r) => [r.membership.userId, r.id]),
    )
    for (const delivery of claimed) {
      const device = byHash.get(delivery.tokenHash)
      if (!device) continue
      deliveryIds.push(delivery.id)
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
  }
  if (!messages.length) return result
  const sent = await (options.send ?? sendExpoPushMessages)(messages, {
    accessToken: process.env.EXPO_ACCESS_TOKEN ?? null,
  })
  const idsWith = (outcome: "sent" | "unregistered") =>
    deliveryIds.filter((_, index) => sent.outcomes[index] === outcome)
  const sentIds = idsWith("sent")
  const unregisteredIds = idsWith("unregistered")
  if (sentIds.length)
    await db.businessPushDelivery.updateMany({
      where: { id: { in: sentIds } },
      data: { status: "SENT" },
    })
  if (unregisteredIds.length)
    await db.businessPushDelivery.updateMany({
      where: { id: { in: unregisteredIds } },
      data: { status: "UNREGISTERED" },
    })
  if (sent.unregisteredTokens.length)
    await pushDevices(db).updateMany({
      where: { token: { in: sent.unregisteredTokens } },
      data: { disabledAt: new Date() },
    })
  result.sent += sent.sent
  result.failed += sent.failed
  return result
}

/** Never let alert delivery fail the command that caused it. */
export async function pushBusinessAlertsSafely(
  db: PrismaClient,
  eventIds: readonly string[],
): Promise<BusinessAlertPushResult> {
  try {
    return await pushBusinessAlerts(db, eventIds)
  } catch (error) {
    console.error(
      "business alert push failed",
      error instanceof Error ? error.message : error,
    )
    return { sent: 0, failed: eventIds.length, skipped: 0 }
  }
}

/**
 * Safety net in the scheduled cadence: push recent alerts that no request
 * pushed (a lost response, or a write path that only records). Only events
 * with an unread recipient on an active device and no delivery row yet.
 */
export async function pushUnsentBusinessAlerts(
  db: PrismaClient,
  input: { now?: Date; limit?: number } = {},
) {
  const now = input.now ?? new Date()
  const events = await db.businessActivityEvent.findMany({
    where: {
      type: { in: [...businessAlertTypes] },
      recordedAt: {
        gte: new Date(now.getTime() - SWEEP_WINDOW_MS),
        lte: new Date(now.getTime() - SWEEP_GRACE_MS),
      },
      pushDeliveries: { none: {} },
      receipts: {
        some: {
          state: "UNREAD",
          membership: {
            user: { pushDevices: { some: { disabledAt: null } } },
          },
        },
      },
    },
    orderBy: { recordedAt: "asc" },
    take: Math.min(input.limit ?? 50, 200),
    select: { id: true },
  })
  return {
    events: events.length,
    ...(await pushBusinessAlertsSafely(
      db,
      events.map((event) => event.id),
    )),
  }
}

/**
 * Stock alert hook: call right after a write that lowers a Store's available
 * loose stock (on hand minus reserved) for one balance source. Fires at most
 * once per downward crossing: the balance revision is the dedupe key, and a
 * crossing only exists when the level was above before this write. The
 * event is noted on `tx`; the transaction owner pushes it after commit (and
 * the cadence sweep catches any it does not).
 * Never throws; a failed alert must not fail the stock write.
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
    const before = Number(input.availableBefore)
    const after = Number(input.availableAfter)
    if (!(after < before)) return null
    const product = await tx.catalogProduct.findFirst({
      where: { id: input.productId, catalogItem: { tenantId: input.tenantId } },
      select: {
        lowStockLevel: true,
        catalogItem: { select: { id: true, name: true, status: true } },
      },
    })
    if (!product || product.catalogItem.status !== "ACTIVE") return null
    const lowStockLevel =
      product.lowStockLevel === null ? null : Number(product.lowStockLevel)
    const type = stockThresholdCrossed({ before, after, lowStockLevel })
    if (!type) return null
    return await recordBusinessAlertInTransaction(tx, {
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
  } catch (error) {
    console.error(
      "stock threshold alert failed",
      error instanceof Error ? error.message : error,
    )
    return null
  }
}

type DecimalLike = { toString(): string }

/**
 * Stock alert for a write that set a balance's on-hand quantity (adjustment,
 * internal use, count, transfer out). Only loose (Shared Pool) stock is in
 * the units the low-stock level uses, matching the sale path. Reserved stock
 * is unchanged by these writes.
 */
export function recordStockDecreaseAlertInTransaction(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string
    storeId: string
    balance: {
      id: string
      kind: string
      productId: string
      revision: number
      onHandQuantity: DecimalLike
      reservedQuantity: DecimalLike
    }
    onHandAfter: DecimalLike
    origin?: "online" | "pos" | "dashboard" | "native" | "system"
  },
) {
  if (input.balance.kind !== "SHARED_POOL") return Promise.resolve(null)
  const reserved = Number(input.balance.reservedQuantity.toString())
  return recordStockThresholdAlertInTransaction(tx, {
    tenantId: input.tenantId,
    storeId: input.storeId,
    balanceSourceId: input.balance.id,
    balanceRevision: input.balance.revision + 1,
    productId: input.balance.productId,
    availableBefore: String(
      Number(input.balance.onHandQuantity.toString()) - reserved,
    ),
    availableAfter: String(Number(input.onHandAfter.toString()) - reserved),
    origin: input.origin ?? "dashboard",
  })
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
  // Opened from a phone notification: mark this member's deliveries of those
  // alerts as opened (even when the receipt was already read in the list).
  if (input.source === "push" && input.receiptIds?.length) {
    const receipts = await db.businessNotificationReceipt.findMany({
      where: {
        tenantId: viewer.tenantId,
        membershipId: member.id,
        id: { in: input.receiptIds },
      },
      select: { eventId: true },
    })
    if (receipts.length)
      await db.businessPushDelivery.updateMany({
        where: {
          tenantId: viewer.tenantId,
          userId: viewer.userId,
          eventId: { in: receipts.map((receipt) => receipt.eventId) },
          openedAt: null,
        },
        data: { openedAt: new Date() },
      })
  }
  return { changed: result.count }
}
