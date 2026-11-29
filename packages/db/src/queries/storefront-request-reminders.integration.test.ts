import { afterAll, expect, setDefaultTimeout, test } from "bun:test"
import { randomUUID } from "node:crypto"
import {
  STOREFRONT_REQUEST_EXPIRY_AFTER_MS,
  STOREFRONT_REQUEST_REMINDER_AFTER_MS,
  storefrontExpiryReasons,
  sweepStorefrontRequestReminders,
} from "./storefront-order-lifecycle"

setDefaultTimeout(120_000)
/**
 * Guarded: runs against the local QA database only
 * (`RUN_DATABASE_INTEGRATION_TESTS=1`). It inserts its own requests in the
 * Adaeze Styles QA business, sweeps only that business, and removes them.
 */
const check =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "1" ? test : test.skip

const created: string[] = []
afterAll(async () => {
  if (!created.length) return
  const { prisma } = await import("../client")
  await prisma.storefrontOrderRequest.deleteMany({
    where: { id: { in: created } },
  })
})

check(
  "reminds the business once after a day and expires week-old requests with a customer-facing reason",
  async () => {
    const { prisma: db } = await import("../client")
    const template = await db.storefrontOrderRequest.findFirst({
      where: {
        tenant: {
          slug: "video-20261008-video-v1-web-boutique-qa",
          dataClassification: "QA",
        },
      },
      select: { tenantId: true, storeId: true, siteId: true, releaseId: true },
    })
    if (!template) throw Error("Expected the Adaeze Styles QA business")
    const now = new Date()
    const ago = (ms: number) => new Date(now.getTime() - ms)
    const make = async (
      status: "SUBMITTED" | "NEEDS_INFORMATION",
      at: Date,
    ) => {
      const key = randomUUID()
      const row = await db.storefrontOrderRequest.create({
        data: {
          ...template,
          reference: `T-${key.slice(0, 6).toUpperCase()}`,
          clientRequestId: key,
          payloadHash: key,
          status,
          customerName: "Sweep QA",
          customerPhone: "+2348030000000",
          fulfilment: "PICKUP",
          currencyCode: "NGN",
          observedSubtotalMinor: 100,
          receiptTokenDigest: `test:${key}`,
          createdAt: at,
        },
        select: { id: true },
      })
      created.push(row.id)
      return row.id
    }
    const due = await make(
      "SUBMITTED",
      ago(STOREFRONT_REQUEST_REMINDER_AFTER_MS + 3600_000),
    )
    const fresh = await make("SUBMITTED", ago(3600_000))
    const staleBusiness = await make(
      "SUBMITTED",
      ago(STOREFRONT_REQUEST_EXPIRY_AFTER_MS + 3600_000),
    )
    const staleCustomer = await make(
      "NEEDS_INFORMATION",
      ago(STOREFRONT_REQUEST_EXPIRY_AFTER_MS + 3600_000),
    )
    const scope = { tenantIds: [template.tenantId] }

    const first = await sweepStorefrontRequestReminders(db, now, scope)
    expect(first.reminded).toBeGreaterThanOrEqual(1)
    expect(first.expired).toBeGreaterThanOrEqual(2)

    const rows = await db.storefrontOrderRequest.findMany({
      where: { id: { in: created } },
      select: {
        id: true,
        status: true,
        staffResponse: true,
        reminderSentAt: true,
        alerts: { select: { dedupeKey: true } },
      },
    })
    const byId = new Map(rows.map((row) => [row.id, row]))
    expect(byId.get(due)?.status).toBe("SUBMITTED")
    expect(byId.get(due)?.reminderSentAt).not.toBeNull()
    expect(byId.get(due)?.alerts.map((alert) => alert.dedupeKey)).toEqual([
      `order-request:${due}:reminder`,
    ])
    expect(byId.get(fresh)?.reminderSentAt).toBeNull()
    expect(byId.get(fresh)?.alerts).toEqual([])
    expect(byId.get(staleBusiness)?.status).toBe("DECLINED")
    expect(byId.get(staleBusiness)?.staffResponse).toBe(
      storefrontExpiryReasons.business,
    )
    expect(byId.get(staleCustomer)?.status).toBe("DECLINED")
    expect(byId.get(staleCustomer)?.staffResponse).toBe(
      storefrontExpiryReasons.customer,
    )

    // A second tick changes nothing: one reminder, expiry already applied.
    await sweepStorefrontRequestReminders(db, now, scope)
    const again = await db.storefrontMerchantAlert.count({
      where: { orderRequestId: due },
    })
    expect(again).toBe(1)
  },
)
