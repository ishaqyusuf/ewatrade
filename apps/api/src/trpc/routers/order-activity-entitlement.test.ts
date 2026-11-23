import { expect, test } from "bun:test"
import { createCallerFactory } from "../init"
import { ordersRouter } from "./orders"

const createCaller = createCallerFactory(ordersRouter)

test("direct target and confirm requests recheck Free before storage access", async () => {
  const reads: unknown[] = []
  let planReads = 0
  let promotions = 0
  const db = {
    commercialOrderAttachment: {
      async findFirst(query: unknown) {
        reads.push(query)
        return {
          id: "attachment-a",
          tenantId: "tenant-a",
          orderId: "order-a",
          status: "PENDING_UPLOAD",
          uploadExpiresAt: new Date(Date.now() + 60_000),
          kind: "VIDEO",
          contentType: "video/mp4",
          contentDigest: "a".repeat(64),
          sizeBytes: 64,
        }
      },
      async updateMany() {
        promotions += 1
        throw new Error("A denied upload must not promote")
      },
    },
    tenant: {
      async findUniqueOrThrow(query: unknown) {
        planReads += 1
        expect(query).toMatchObject({ where: { id: "tenant-a" } })
        return { metadata: null, subscription: { plan: { key: "free" } } }
      },
    },
  }
  const caller = createCaller({
    db,
    requestId: "test-request",
    session: {
      session: { id: "session-a", token: "test-token" },
      user: { id: "actor-a" },
    },
    tenantContext: {
      // Cached paid plan deliberately disagrees with the fresh server read.
      tenant: {
        id: "tenant-a",
        qaPurgeStartedAt: null,
        retailOpsPlanId: "pro",
        dataClassification: "INVALID_STORAGE_PROFILE",
      },
      membership: { id: "membership-a", role: "OWNER" },
      activeStore: { id: "store-a" },
      stores: [{ id: "store-a" }],
    },
  } as never)
  for (const method of [
    caller.activity.uploadTarget,
    caller.activity.confirmUpload,
  ])
    await expect(
      method({ attachmentId: "attachment-a" }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Upgrade from Free to attach photos, videos and documents.",
    })
  expect(planReads).toBe(2)
  expect(promotions).toBe(0)
  expect(reads).toHaveLength(2)
  for (const query of reads)
    expect(query).toMatchObject({
      where: { id: "attachment-a", tenantId: "tenant-a" },
    })
})

test("a shared receipt only binds to a payment on the selected order and active store", async () => {
  const reads: unknown[] = []
  const creates: unknown[] = []
  const db = {
    commercialOrder: {
      async findFirst(query: unknown) {
        expect(query).toMatchObject({
          where: { tenantId: "tenant-a", storeId: "store-a", id: "order-a" },
        })
        return { id: "order-a", storeId: "store-a" }
      },
    },
    commercialOrderPayment: {
      async findFirst(query: { where: { id: string } }) {
        reads.push(query)
        return query.where.id === "payment-a" ? { id: "payment-a" } : null
      },
    },
    commercialOrderActivity: {
      async findUnique() {
        return null
      },
      async create(query: { data: unknown }) {
        creates.push(query.data)
        return {
          ...(query.data as object),
          id: "activity-a",
          createdAt: new Date(),
          attachments: [
            {
              id: "attachment-a",
              status: "PENDING_UPLOAD",
              uploadExpiresAt: new Date(Date.now() + 1000),
            },
          ],
        }
      },
    },
    tenant: {
      async findUniqueOrThrow() {
        return { metadata: null, subscription: { plan: { key: "pro" } } }
      },
      async findMany() {
        return []
      },
    },
  }
  const caller = createCaller({
    db,
    requestId: "test",
    session: {
      session: { id: "session-a", token: "test-token" },
      user: { id: "actor-a" },
    },
    tenantContext: {
      tenant: { id: "tenant-a", qaPurgeStartedAt: null },
      membership: { id: "membership-a", role: "OWNER" },
      activeStore: { id: "store-a" },
      stores: [{ id: "store-a" }, { id: "store-b" }],
    },
  } as never)
  const input = {
    orderId: "order-a",
    storeId: "store-a",
    paymentId: "payment-a",
    clientActivityId: "shared-receipt-a",
    attachments: [
      {
        contentType: "application/pdf",
        contentDigest: "b".repeat(64),
        sizeBytes: 128,
        fileName: "Receipt.pdf",
      },
    ],
  }
  await expect(
    caller.activity.add({ ...input, storeId: "store-b" }),
  ).rejects.toMatchObject({ code: "FORBIDDEN" })
  await expect(
    caller.activity.add({ ...input, paymentId: "payment-b" }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" })
  await expect(
    caller.activity.add({ ...input, attachments: [] }),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" })
  expect(creates).toHaveLength(0)
  await expect(caller.activity.add(input)).resolves.toMatchObject({
    paymentId: "payment-a",
    id: "activity-a",
  })
  expect(reads.at(-1)).toMatchObject({
    where: {
      tenantId: "tenant-a",
      storeId: "store-a",
      orderId: "order-a",
      id: "payment-a",
      type: "PAYMENT",
      method: { not: "CUSTOMER_CREDIT" },
    },
  })
  expect(creates).toHaveLength(1)
  expect(creates[0]).toMatchObject({
    tenantId: "tenant-a",
    orderId: "order-a",
    paymentId: "payment-a",
  })
})
