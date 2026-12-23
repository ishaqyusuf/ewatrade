import { expect, mock, test } from "bun:test"
import { initTRPC } from "@trpc/server"
import { DOMAIN_TERMS_VERSION } from "../../schemas/domains"

const t = initTRPC.context().create()
mock.module("../../trpc/init", () => ({
  createTRPCRouter: t.router,
  publicProcedure: t.procedure,
  protectedProcedure: t.procedure,
  authenticatedProcedure: t.procedure,
}))
const { domainsRouter } = await import("../../trpc/routers/domains")
const { domainIntentRouter } = await import("../../trpc/routers/domain-intent")

const checkoutUrl = "https://example.invalid/payment"
function session(source: string, role = "OWNER") {
  const findFirst = mock(async () => ({
    id: "order",
    checkoutUrl,
    createdAt: new Date(),
    updatedAt: new Date(),
    registeredAt: null,
    paymentStatus: "PENDING",
  }))
  const ctx = {
    requestHeaders: new Headers({ "x-trpc-source": source }),
    tenantContext: { membership: { role }, tenant: { id: "tenant" } },
    db: { domainOrder: { findFirst } },
  } as unknown as Parameters<typeof domainsRouter.createCaller>[0]
  return {
    domains: domainsRouter.createCaller(ctx),
    intents: domainIntentRouter.createCaller(ctx),
    findFirst,
  }
}
for (const source of ["mobile", "MoBiLe"]) {
  for (const surface of [undefined, "dashboard"] as const) {
    test(`reject ${source} checkout with ${surface ?? "omitted"} surface`, async () => {
      const { domains, intents } = session(source)
      const common = {
        termsVersion: DOMAIN_TERMS_VERSION,
        ...(surface ? { surface } : {}),
      } as const
      const denied = {
        code: "FORBIDDEN",
        message: "Domain purchases are unavailable in the app.",
      }
      await expect(
        domains.createCheckout({
          ...common,
          idempotencyKey: "test-domain",
          quoteId: "quote",
          registrantProfileId: "profile",
        }),
      ).rejects.toMatchObject(denied)
      await expect(
        intents.startCheckout({ ...common, intentId: "intent" }),
      ).rejects.toMatchObject(denied)
    })
  }
}
for (const source of ["mobile", "dashboard"]) {
  test(`scope pending order and filter payment URL for ${source}`, async () => {
    const { domains, findFirst } = session(source)
    const order = await domains.order({ orderId: "order" })
    expect(order).toMatchObject({
      paymentStatus: "PENDING",
      checkoutUrl: source === "mobile" ? null : checkoutUrl,
    })
    expect(findFirst).toHaveBeenCalledTimes(1)
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: "order", tenantId: "tenant" },
    })
  })
}
test("cashier cannot read a domain order", async () => {
  const { domains, findFirst } = session("mobile", "CASHIER")
  await expect(domains.order({ orderId: "order" })).rejects.toMatchObject({
    code: "FORBIDDEN",
  })
  expect(findFirst).not.toHaveBeenCalled()
})
