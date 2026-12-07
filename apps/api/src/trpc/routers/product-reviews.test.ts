import { expect, test } from "bun:test"
import { createCallerFactory, createTRPCRouter } from "../init"
import { productReviewsRouter } from "./product-reviews"

const router = createTRPCRouter({ productReviews: productReviewsRouter })

function fixture(options: { role?: string; scoped?: boolean } = {}) {
  const writes: string[] = []
  const role = options.role ?? "OWNER"
  const active = { id: "store-active" }
  const noRows = {
    findMany: async () => [],
    findFirst: async () => null,
    count: async () => 0,
  }
  const caller = createCallerFactory(router)({
    db: {
      productReview: {
        ...noRows,
        updateMany: async () => {
          writes.push("productReview.updateMany")
          return { count: 1 }
        },
      },
      productReviewSummary: {
        aggregate: async () => ({ _sum: { reviewCount: 4, ratingSum: 18 } }),
        findMany: async () => [],
      },
      $transaction: async () => {
        writes.push("$transaction")
      },
    },
    session: {
      session: { id: "session", token: "inert" },
      user: { id: "actor" },
    },
    tenantContext: {
      tenant: {
        id: "tenant",
        name: "Ada Fabrics",
        dataClassification: "LIVE",
        qaPurgeStartedAt: null,
      },
      membership: { id: "membership", role },
      activeStore: active,
      stores: [active],
      staffAccess: options.scoped
        ? {
            mode: "SCOPED",
            businessRole: role,
            status: "ACTIVE",
            catalogEditor: false,
            assignments: [
              { storeId: "store-active", role: "CASHIER", status: "ACTIVE" },
            ],
          }
        : undefined,
    },
    qaSessionScope: null,
  } as never)
  return { caller, writes }
}

const hide = {
  reviewId: "review_1",
  expectedRevision: 1,
  reason: "SPAM",
}

test("owners read with manage rights; cashiers read without them", async () => {
  expect(await fixture().caller.productReviews.overview()).toEqual({
    count: 4,
    average: 4.5,
    toAnswer: 0,
    hidden: 0,
    items: [],
    canManage: true,
  })
  for (const options of [
    { role: "CASHIER" },
    { role: "CASHIER", scoped: true },
  ])
    expect(
      (await fixture(options).caller.productReviews.overview()).canManage,
    ).toBe(false)
})

test("only Owners and Admins can reply, hide or show again", async () => {
  for (const role of ["MANAGER", "CASHIER", "OPERATOR"]) {
    const state = fixture({ role })
    await expect(state.caller.productReviews.hide(hide)).rejects.toMatchObject({
      code: "FORBIDDEN",
    })
    await expect(
      state.caller.productReviews.reply({
        reviewId: "review_1",
        expectedRevision: 1,
        reply: "Thanks",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" })
    expect(state.writes).toEqual([])
  }
  // Scoped staff may read the reviews list at their Store.
  const scoped = fixture({ role: "CASHIER", scoped: true })
  expect(
    (await scoped.caller.productReviews.list({ filter: "to_answer" }))
      .canManage,
  ).toBe(false)
})

test("members without order access read nothing", async () => {
  await expect(
    fixture({ role: "MEMBER" }).caller.productReviews.list({}),
  ).rejects.toMatchObject({ code: "FORBIDDEN" })
})

test("a missing review is not found, and an unknown hide reason is refused", async () => {
  const state = fixture()
  await expect(state.caller.productReviews.hide(hide)).rejects.toMatchObject({
    code: "NOT_FOUND",
  })
  await expect(
    state.caller.productReviews.hide({ ...hide, reason: "RUDE" }),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" })
  expect(state.writes).toEqual([])
})
