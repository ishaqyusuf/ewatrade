import { expect, mock, test } from "bun:test"
import { listStorefrontServiceRequests } from "./storefront-service-requests"
import type { DbClient } from "./types"

for (const count of [0, 1, 50]) {
  test(`loads quotes for a page of ${count} service requests`, async () => {
    const page = Array.from({ length: count }, (_, i) => ({
      id: `context-${i}`,
      serviceRequest: {
        id: `request-${i}`,
        status: "SUBMITTED",
        customerPhone: null,
      },
    }))
    const findPage = mock(async () =>
      count
        ? [...page, { id: "lookahead", serviceRequest: { id: "out-of-page" } }]
        : [],
    )
    const findQuotes = mock(async () => [
      {
        sourceId: page.at(-1)?.serviceRequest.id,
        versions: [
          {
            id: "version",
            status: "ACCEPTED",
            acceptedOrderId: "order",
            acceptedOrder: {
              status: "COMPLETED",
              paymentStatus: "PAID",
              manualPaymentLinks: [],
            },
          },
        ],
      },
    ])
    const db = {
      storefrontServiceRequestContext: { findMany: findPage },
      commerceQuote: { findMany: findQuotes },
    } as unknown as DbClient
    const result = await listStorefrontServiceRequests(db, {
      tenantId: "tenant",
      storeIds: ["store"],
      filter: "all",
      take: Math.max(count, 1),
    })
    expect(findPage).toHaveBeenCalledTimes(1)
    expect(findPage).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: "tenant",
          serviceRequest: { storeId: { in: ["store"] } },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: Math.max(count, 1) + 1,
      }),
    )
    expect(findQuotes).toHaveBeenCalledTimes(count ? 1 : 0)
    expect(result.items.map((row) => row.id)).toEqual(page.map((row) => row.id))
    expect(result.nextCursor).toBe(page.at(-1)?.id ?? null)
    if (!count) return
    expect(findQuotes).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: "tenant",
          sourceType: "SERVICE_REQUEST",
          sourceId: { in: page.map((row) => row.serviceRequest.id) },
        },
        select: expect.objectContaining({
          versions: expect.objectContaining({
            where: { status: { not: "DRAFT" } },
            orderBy: { version: "desc" },
            take: 1,
            select: expect.objectContaining({
              acceptedOrder: expect.objectContaining({
                where: { tenantId: "tenant" },
              }),
            }),
          }),
        }),
      }),
    )
    expect(result.items.at(-1)).toMatchObject({
      lifecycle: "completed",
      quote: { id: "version", acceptedOrderId: "order" },
    })
    expect(result.items.at(-1)?.quote).not.toHaveProperty("acceptedOrder")
    if (count > 1) expect(result.items[0]?.quote).toBeNull()
  })
}
