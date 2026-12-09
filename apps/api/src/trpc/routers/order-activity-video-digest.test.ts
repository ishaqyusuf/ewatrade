import { expect, test } from "bun:test"

// The full router builds a Prisma client on import; these tests pass a fake db.
process.env.EWATRADE_DATABASE_URL ??= "postgresql://test:test@127.0.0.1:1/test"
const { createCallerFactory } = await import("../init")
const { appRouter } = await import("./_app")
const createCaller = createCallerFactory(appRouter)

function setup() {
  const creates: {
    attachments: { create: { contentDigest: string | null }[] }
  }[] = []
  const db = {
    commercialOrder: {
      async findFirst() {
        return { id: "order-a", storeId: "store-a" }
      },
    },
    commercialOrderActivity: {
      async findUnique() {
        return null
      },
      async create(query: { data: (typeof creates)[number] }) {
        creates.push(query.data)
        return {
          ...query.data,
          id: "activity-a",
          createdAt: new Date(),
          attachments: [],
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
      stores: [{ id: "store-a" }],
    },
  } as never)
  return { caller, creates }
}

test("a video may be posted without a SHA-256", async () => {
  const { caller, creates } = setup()
  await caller.orders.activity.add({
    orderId: "order-a",
    clientActivityId: "video-without-digest",
    attachments: [{ contentType: "video/mp4", sizeBytes: 60 * 1024 * 1024 }],
  })
  expect(creates).toHaveLength(1)
  expect(creates[0]?.attachments.create).toMatchObject([
    { contentDigest: null, contentType: "video/mp4", kind: "VIDEO" },
  ])
})

test("photos and PDFs still need their SHA-256", async () => {
  const { caller, creates } = setup()
  for (const contentType of ["image/jpeg", "application/pdf"])
    await expect(
      caller.orders.activity.add({
        orderId: "order-a",
        clientActivityId: `no-digest-${contentType}`,
        attachments: [{ contentType, sizeBytes: 1024 }],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" })
  expect(creates).toHaveLength(0)
})

test("a video without a SHA-256 still has the 100 MB cap", async () => {
  const { caller, creates } = setup()
  await expect(
    caller.orders.activity.add({
      orderId: "order-a",
      clientActivityId: "video-too-large",
      attachments: [
        { contentType: "video/mp4", sizeBytes: 100 * 1024 * 1024 + 1 },
      ],
    }),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" })
  expect(creates).toHaveLength(0)
})
