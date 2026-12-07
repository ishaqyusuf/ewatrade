import { afterAll, expect, setDefaultTimeout, test } from "bun:test"
import { randomUUID } from "node:crypto"
import {
  ProductReviewError,
  deleteOwnProductReview,
  findReviewEligibility,
  getCustomerReviewAccount,
  getMerchantItemReviewSummary,
  getMerchantProductReview,
  getOwnProductReviewState,
  hideProductReview,
  listMerchantProductReviews,
  listPublicProductReviews,
  replyToProductReview,
  submitProductReview,
  unhideProductReview,
} from "./product-reviews"

setDefaultTimeout(180_000)
/**
 * Guarded: runs against the local QA database only
 * (`RUN_DATABASE_INTEGRATION_TESTS=1`). It creates its own customers, order
 * requests and shop orders in the Adaeze Styles QA business and removes them.
 */
const check =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "1" ? test : test.skip

const cleanup = {
  customers: [] as string[],
  requests: [] as string[],
  orders: [] as string[],
  summaries: [] as { tenantId: string; catalogItemId: string }[],
}
afterAll(async () => {
  const { prisma } = await import("../client")
  await prisma.storefrontOrderRequest.deleteMany({
    where: { id: { in: cleanup.requests } },
  })
  await prisma.commercialOrder.deleteMany({
    where: { id: { in: cleanup.orders } },
  })
  // Reviews and audit events go with the customer.
  await prisma.storefrontCustomer.deleteMany({
    where: { id: { in: cleanup.customers } },
  })
  for (const key of cleanup.summaries)
    await prisma.productReviewSummary.deleteMany({ where: key })
})

const DAY = 24 * 60 * 60_000

check(
  "only real buyers can review; summary follows create, edit, hide, show again and delete",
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
    const { tenantId, storeId } = template
    const offerings = await db.sellableOffering.findMany({
      where: {
        tenantId,
        catalogItem: { status: "ACTIVE", productReviews: { none: {} } },
      },
      select: { id: true, catalogItemId: true, name: true, kind: true },
      take: 40,
    })
    const item = offerings[0]
    const other = offerings.find((o) => o.catalogItemId !== item?.catalogItemId)
    if (!item || !other) throw Error("Expected two published items")
    // Fresh items for this run: no other reviews exist on them from earlier runs.
    const existing = await db.productReview.count({
      where: {
        tenantId,
        catalogItemId: { in: [item.catalogItemId, other.catalogItemId] },
      },
    })
    if (existing) throw Error("Expected no reviews on the test items")
    cleanup.summaries.push(
      { tenantId, catalogItemId: item.catalogItemId },
      { tenantId, catalogItemId: other.catalogItemId },
    )
    const staff = await db.membership.findFirst({
      where: { tenantId },
      select: { userId: true },
    })
    if (!staff) throw Error("Expected a staff member")
    const otherTenant = await db.tenant.findFirst({
      where: { id: { not: tenantId }, dataClassification: "QA" },
      select: { id: true },
    })
    if (!otherTenant) throw Error("Expected another QA business")

    const tag = randomUUID().slice(0, 8)
    const customer = async (name: string, phone: string | null) => {
      const row = await db.storefrontCustomer.create({
        data: {
          tenantId,
          displayName: name,
          phoneE164: phone,
          emailNormalized: phone
            ? null
            : `${tag}-${name.toLowerCase()}@qa.test`,
        },
        select: { id: true },
      })
      cleanup.customers.push(row.id)
      return row.id
    }
    const request = async (
      customerId: string,
      line: { offeringId: string; catalogItemId: string },
      state: {
        status?: "CONFIRMED" | "SUBMITTED"
        readyAt?: Date | null
        cancelledAt?: Date | null
      },
    ) => {
      const key = randomUUID()
      const row = await db.storefrontOrderRequest.create({
        data: {
          ...template,
          reference: `RV-${key.slice(0, 6).toUpperCase()}`,
          clientRequestId: key,
          payloadHash: key,
          status: state.status ?? "CONFIRMED",
          customerId,
          customerName: "Review QA",
          customerPhone: "+2348030000000",
          fulfilment: "PICKUP",
          currencyCode: "NGN",
          observedSubtotalMinor: 100,
          receiptTokenDigest: key,
          readyAt: state.readyAt ?? null,
          cancelledAt: state.cancelledAt ?? null,
          lines: {
            create: {
              position: 0,
              offeringId: line.offeringId,
              catalogItemId: line.catalogItemId,
              itemName: "Leather slides",
              optionName: "Size 44",
              quantity: 1,
              observedUnitPriceMinor: 100,
              currencyCode: "NGN",
              observedAvailability: "IN_STOCK",
            },
          },
        },
        select: { id: true },
      })
      cleanup.requests.push(row.id)
      return row.id
    }
    const shopOrder = async (
      phone: string,
      status: "COMPLETED" | "CONFIRMED",
      completedAt: Date | null,
    ) => {
      const key = randomUUID()
      const row = await db.commercialOrder.create({
        data: {
          tenantId,
          storeId,
          clientOrderId: key,
          payloadHash: key,
          orderNumber: `RVQA-${key.slice(0, 8)}`,
          status,
          currencyCode: "NGN",
          subtotalMinor: 100,
          totalMinor: 100,
          customerPhone: phone,
          createdByUserId: staff.userId,
          completedAt,
          lines: {
            create: {
              offeringId: item.id,
              kind: item.kind,
              quantity: 1,
              totalMinor: 100,
            },
          },
        },
        select: { id: true },
      })
      cleanup.orders.push(row.id)
      return row.id
    }
    const key = { tenantId, catalogItemId: item.catalogItemId }
    const eligible = async (
      customerId: string,
      catalogItemId = item.catalogItemId,
    ) =>
      (await findReviewEligibility(db, { tenantId, customerId, catalogItemId }))
        .eligible

    // Online: fulfilled counts; confirmed-not-ready, cancelled, other product don't.
    const ada = await customer("Adaeze Kalu", null)
    await request(
      ada,
      { offeringId: item.id, catalogItemId: item.catalogItemId },
      {},
    )
    expect(await eligible(ada)).toBe(false)
    const cancelled = await customer("Bola Ade", null)
    await request(
      cancelled,
      { offeringId: item.id, catalogItemId: item.catalogItemId },
      { readyAt: new Date(), cancelledAt: new Date() },
    )
    expect(await eligible(cancelled)).toBe(false)
    const submitted = await customer("Chidi Obi", null)
    await request(
      submitted,
      { offeringId: item.id, catalogItemId: item.catalogItemId },
      { status: "SUBMITTED", readyAt: new Date() },
    )
    expect(await eligible(submitted)).toBe(false)
    const old = await customer("Dayo Ojo", null)
    await request(
      old,
      { offeringId: item.id, catalogItemId: item.catalogItemId },
      { readyAt: new Date(Date.now() - 400 * DAY) },
    )
    expect(await eligible(old)).toBe(false)

    await request(
      ada,
      { offeringId: item.id, catalogItemId: item.catalogItemId },
      {
        readyAt: new Date(),
      },
    )
    const adaCheck = await findReviewEligibility(db, {
      tenantId,
      customerId: ada,
      catalogItemId: item.catalogItemId,
    })
    expect(adaCheck).toMatchObject({
      eligible: true,
      source: "ONLINE_ORDER",
      optionName: "Size 44",
    })
    expect(await eligible(ada, other.catalogItemId)).toBe(false)
    expect(
      (
        await findReviewEligibility(db, {
          tenantId: otherTenant.id,
          customerId: ada,
          catalogItemId: item.catalogItemId,
        })
      ).eligible,
    ).toBe(false)

    // Shop: completed order matched by the verified phone, in national form too.
    const sani = await customer("Sani Danjuma", "+2348059990001")
    await shopOrder("0805 999 0001", "CONFIRMED", null)
    expect(await eligible(sani)).toBe(false)
    const shopId = await shopOrder("0805 999 0001", "COMPLETED", new Date())
    expect(
      await findReviewEligibility(db, {
        tenantId,
        customerId: sani,
        catalogItemId: item.catalogItemId,
      }),
    ).toMatchObject({
      eligible: true,
      source: "SHOP_ORDER",
      commercialOrderId: shopId,
    })
    // Shop purchases also wait on the account page (D1).
    const saniWaiting = await getCustomerReviewAccount(db, {
      tenantId,
      customerId: sani,
    })
    expect(
      saniWaiting.waiting.find((w) => w.catalogItemId === item.catalogItemId),
    ).toMatchObject({ optionName: item.name, orderRef: expect.any(String) })

    // Refunded (fully returned) line no longer counts.
    const efe = await customer("Efe Ugo", "+2348059990002")
    const returned = await shopOrder("+2348059990002", "COMPLETED", new Date())
    expect(await eligible(efe)).toBe(true)
    await db.commercialOrder.update({
      where: { id: returned },
      data: { status: "REFUNDED" },
    })
    expect(await eligible(efe)).toBe(false)

    // Not eligible → refused.
    await expect(
      submitProductReview(db, {
        tenantId,
        customerId: submitted,
        review: {
          catalogItemId: item.catalogItemId,
          rating: 5,
          clientOperationId: randomUUID(),
        },
      }),
    ).rejects.toBeInstanceOf(ProductReviewError)

    // Create, replay, edit.
    const op = randomUUID()
    const first = await submitProductReview(db, {
      tenantId,
      customerId: ada,
      review: {
        catalogItemId: item.catalogItemId,
        rating: 2,
        title: "Too tight",
        body: "Size 44 runs small. See <b>www.other-shop.com</b>",
        clientOperationId: op,
      },
    })
    const replay = await submitProductReview(db, {
      tenantId,
      customerId: ada,
      review: {
        catalogItemId: item.catalogItemId,
        rating: 2,
        clientOperationId: op,
      },
    })
    expect(replay).toMatchObject({ reviewId: first.reviewId, replayed: true })
    const saniReview = await submitProductReview(db, {
      tenantId,
      customerId: sani,
      review: {
        catalogItemId: item.catalogItemId,
        rating: 5,
        clientOperationId: randomUUID(),
      },
    })
    let page = await listPublicProductReviews(db, key)
    expect(page.summary).toEqual({
      count: 2,
      average: 3.5,
      stars: [0, 1, 0, 0, 1],
    })
    expect(page.reviews[0]).toMatchObject({
      reviewer: "Sani D.",
      optionName: item.name,
    })
    expect(page.reviews.find((r) => r.id === first.reviewId)?.body).toBe(
      "Size 44 runs small. See",
    )
    expect(page.reviews.every((r) => !r.edited)).toBe(true)
    await expect(
      submitProductReview(db, {
        tenantId,
        customerId: ada,
        review: {
          catalogItemId: item.catalogItemId,
          rating: 3,
          clientOperationId: randomUUID(),
          expectedRevision: 9,
        },
      }),
    ).rejects.toMatchObject({ code: "STALE" })
    const edited = await submitProductReview(db, {
      tenantId,
      customerId: ada,
      review: {
        catalogItemId: item.catalogItemId,
        rating: 1,
        title: "Too tight",
        clientOperationId: randomUUID(),
        expectedRevision: first.revision,
      },
    })
    page = await listPublicProductReviews(db, key)
    expect(page.summary).toEqual({
      count: 2,
      average: 3,
      stars: [1, 0, 0, 0, 1],
    })
    expect(page.reviews.find((r) => r.id === first.reviewId)?.edited).toBe(true)
    // A business reply bumps the revision but is not a buyer edit.
    await replyToProductReview(db, {
      tenantId,
      actorUserId: staff.userId,
      reply: {
        reviewId: saniReview.reviewId,
        expectedRevision: saniReview.revision,
        reply: "Thank you, Sani.",
      },
    })
    page = await listPublicProductReviews(db, key)
    expect(
      page.reviews.find((r) => r.id === saniReview.reviewId),
    ).toMatchObject({ edited: false, reply: { text: "Thank you, Sani." } })

    // Business: to answer → reply → hide (needs reason) → buyer sees hidden → show again.
    let inbox = await listMerchantProductReviews(db, {
      tenantId,
      catalogItemId: item.catalogItemId,
      filter: "to_answer",
    })
    expect(inbox.reviews.map((r) => r.id)).toEqual([first.reviewId])
    const replied = await replyToProductReview(db, {
      tenantId,
      actorUserId: staff.userId,
      reply: {
        reviewId: first.reviewId,
        expectedRevision: edited.revision,
        reply: "Sorry! We can swap it.",
      },
    })
    inbox = await listMerchantProductReviews(db, {
      tenantId,
      catalogItemId: item.catalogItemId,
      filter: "to_answer",
    })
    expect(inbox.counts.toAnswer).toBe(0)
    await expect(
      hideProductReview(db, {
        tenantId,
        actorUserId: staff.userId,
        hide: {
          reviewId: first.reviewId,
          expectedRevision: replied.revision,
          reason: "OTHER",
        },
      }),
    ).rejects.toThrow()
    const hidden = await hideProductReview(db, {
      tenantId,
      actorUserId: staff.userId,
      hide: {
        reviewId: first.reviewId,
        expectedRevision: replied.revision,
        reason: "PERSONAL_INFORMATION",
      },
    })
    page = await listPublicProductReviews(db, key)
    expect(page.reviews.map((r) => r.id)).toEqual([saniReview.reviewId])
    expect(page.summary).toEqual({
      count: 1,
      average: 5,
      stars: [0, 0, 0, 0, 1],
    })
    const own = await getOwnProductReviewState(db, {
      tenantId,
      customerId: ada,
      catalogItemId: item.catalogItemId,
    })
    expect(own).toMatchObject({
      kind: "reviewed",
      review: {
        hidden: { reason: "PERSONAL_INFORMATION" },
        reply: { text: "Sorry! We can swap it." },
      },
    })
    const sheet = await getMerchantProductReview(db, {
      tenantId,
      reviewId: first.reviewId,
    })
    expect(sheet?.hidden?.reason).toBe("PERSONAL_INFORMATION")
    expect(sheet?.history.map((h) => h.action)).toEqual([
      "HIDDEN",
      "REPLIED",
      "EDITED",
      "PUBLISHED",
    ])

    // Editing never unhides.
    const editedHidden = await submitProductReview(db, {
      tenantId,
      customerId: ada,
      review: {
        catalogItemId: item.catalogItemId,
        rating: 4,
        clientOperationId: randomUUID(),
        expectedRevision: hidden.revision,
      },
    })
    expect((await listPublicProductReviews(db, key)).summary.count).toBe(1)
    const shown = await unhideProductReview(db, {
      tenantId,
      actorUserId: staff.userId,
      review: {
        reviewId: first.reviewId,
        expectedRevision: editedHidden.revision,
      },
    })
    page = await listPublicProductReviews(db, key)
    expect(page.summary).toEqual({
      count: 2,
      average: 4.5,
      stars: [0, 0, 0, 1, 1],
    })

    const itemSummary = await getMerchantItemReviewSummary(db, key)
    expect(itemSummary.summary.count).toBe(2)

    // Customer delete leaves the list and the summary.
    await deleteOwnProductReview(db, {
      tenantId,
      customerId: ada,
      review: { reviewId: first.reviewId, expectedRevision: shown.revision },
    })
    page = await listPublicProductReviews(db, key)
    expect(page.summary).toEqual({
      count: 1,
      average: 5,
      stars: [0, 0, 0, 0, 1],
    })
    const account = await getCustomerReviewAccount(db, {
      tenantId,
      customerId: ada,
    })
    expect(account.reviews).toHaveLength(0)
    expect(account.waiting.map((w) => w.catalogItemId)).toContain(
      item.catalogItemId,
    )
  },
)
