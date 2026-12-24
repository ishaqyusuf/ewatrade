import { expect, test } from "bun:test"
import { TRPCError } from "@trpc/server"
import { storefrontAnalyticsRouter } from "./storefront-analytics"

function makeCtx(overrides?: {
  role?: string
  tenantId?: string
  dataClassification?: string
  publishedSite?: { id: string } | null
}) {
  const role = overrides?.role ?? "OWNER"
  const tenantId = overrides?.tenantId ?? "tenant-1"
  const publishedSite =
    overrides?.publishedSite === undefined
      ? { id: "site-1" }
      : overrides.publishedSite

  return {
    session: {
      user: {
        id: "user-1",
        email: "owner@business.example",
        name: "Owner",
      },
      session: { id: "sess-1" },
    },
    tenantContext: {
      tenant: {
        id: tenantId,
        name: "Jawdah Farms",
        timezone: "Africa/Lagos",
        dataClassification: overrides?.dataClassification ?? "STANDARD",
      },
      membership: { role },
      activeStore: { id: "store-1", name: "Main Store" },
      stores: [{ id: "store-1", name: "Main Store" }],
    },
    db: {
      site: {
        findFirst: async () => publishedSite,
      },
      commercialOrder: {
        findMany: async () => [],
      },
      storefrontOrderRequest: {
        count: async () => 0,
      },
    },
  } as unknown as Parameters<typeof storefrontAnalyticsRouter.createCaller>[0]
}

test("denies MANAGER and STAFF while allowing OWNER and ADMIN", async () => {
  const range = {
    from: "2026-12-23T00:00:00.000Z",
    before: "2026-12-23T16:00:00.000Z",
  }

  for (const deniedRole of ["MANAGER", "STAFF", "CASHIER"]) {
    const caller = storefrontAnalyticsRouter.createCaller(
      makeCtx({ role: deniedRole }),
    )
    await expect(caller.summary(range)).rejects.toMatchObject({
      code: "FORBIDDEN",
    })
    await expect(caller.sales(range)).rejects.toMatchObject({
      code: "FORBIDDEN",
    })
    await expect(caller.live({})).rejects.toMatchObject({
      code: "FORBIDDEN",
    })
  }

  for (const allowedRole of ["OWNER", "ADMIN"]) {
    const caller = storefrontAnalyticsRouter.createCaller(
      makeCtx({ role: allowedRole }),
    )
    const sales = await caller.sales(range)
    expect(sales.totals.orderCount).toBe(0)
  }
})

test("rejects forged scope fields, reversed ranges, and >90-day ranges", async () => {
  const caller = storefrontAnalyticsRouter.createCaller(makeCtx())

  // Forged extra field rejected by .strict()
  await expect(
    caller.summary({
      from: "2026-12-23T00:00:00.000Z",
      before: "2026-12-23T16:00:00.000Z",
      tenantId: "other-tenant",
    } as never),
  ).rejects.toBeInstanceOf(TRPCError)

  // Reversed range rejected
  await expect(
    caller.summary({
      from: "2026-12-24T00:00:00.000Z",
      before: "2026-12-23T00:00:00.000Z",
    }),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" })

  // > 90 days rejected
  await expect(
    caller.sales({
      from: "2026-08-01T00:00:00.000Z",
      before: "2026-12-23T00:00:00.000Z",
    }),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" })
})

test("returns no_storefront when business has no published storefront", async () => {
  const caller = storefrontAnalyticsRouter.createCaller(
    makeCtx({ publishedSite: null }),
  )
  const summary = await caller.summary({
    from: "2026-12-23T00:00:00.000Z",
    before: "2026-12-23T16:00:00.000Z",
  })
  expect(summary).toEqual({ status: "no_storefront" })

  const live = await caller.live({})
  expect(live).toEqual({ status: "no_storefront" })
})
