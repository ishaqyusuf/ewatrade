import { afterAll, expect, setDefaultTimeout, test } from "bun:test"
import { randomUUID } from "node:crypto"
import type { PrismaClient } from "../../../generated/prisma/client"
import {
  checkShopOnlineBag,
  readShopOnlineCatalog,
  submitShopOnlineOrder,
} from "./shop-online"

setDefaultTimeout(180_000)
/**
 * Guarded: runs against the local QA database only
 * (`RUN_DATABASE_INTEGRATION_TESTS=1`). The refusals use a throwaway
 * business. The happy path needs a business with Online on and a live local
 * QA storefront, named by `SHOP_ONLINE_QA_BUSINESS_ID`, and the local
 * storefront preview env (NODE_ENV=development, APP_ENV / DEV_PROFILE /
 * EWATRADE_ENV_MODE=local, NEXT_PUBLIC_PLATFORM_DOMAIN=localhost); it leaves
 * one QA order request behind.
 */
const enabled = process.env.RUN_DATABASE_INTEGRATION_TESTS === "1"
const check = enabled ? test : test.skip
const liveBusinessId = process.env.SHOP_ONLINE_QA_BUSINESS_ID
const checkLive = enabled && liveBusinessId ? test : test.skip

const cleanup = { tenants: [] as string[] }
afterAll(async () => {
  if (!enabled) return
  const { prisma } = await import("../../client")
  await prisma.tenant.deleteMany({ where: { id: { in: cleanup.tenants } } })
})

async function db(): Promise<PrismaClient> {
  return (await import("../../client")).prisma
}

async function business(client: PrismaClient, online: boolean) {
  const run = randomUUID().slice(0, 8)
  const tenant = await client.tenant.create({
    data: {
      slug: `shop-online-${run}`,
      name: `Online ${run}`,
      type: "MERCHANT",
      dataClassification: "QA",
      shoppingSetting: { create: { inStore: true, online } },
    },
    select: { id: true },
  })
  cleanup.tenants.push(tenant.id)
  return tenant.id
}

const receipt = {
  receiptSecret: "x".repeat(40),
  originForHost: (host: string) => `https://${host}`,
}

check("Online off, or no live storefront: every call refuses", async () => {
  const client = await db()
  for (const online of [false, true]) {
    const businessId = await business(client, online)
    await expect(
      readShopOnlineCatalog(client, { businessId }),
    ).rejects.toMatchObject({ code: "SHOP_NOT_AVAILABLE" })
    await expect(
      checkShopOnlineBag(client, { businessId, lines: [] }),
    ).rejects.toMatchObject({ code: "SHOP_NOT_AVAILABLE" })
    await expect(
      submitShopOnlineOrder(client, { businessId, order: {} }, receipt),
    ).rejects.toMatchObject({ code: "SHOP_NOT_AVAILABLE" })
  }
  await expect(
    readShopOnlineCatalog(client, { businessId: "missing-business" }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" })
})

checkLive(
  "live shop: catalog, search, bag check, order request with replay",
  async () => {
    const client = await db()
    const businessId = liveBusinessId as string
    const catalog = await readShopOnlineCatalog(client, { businessId })
    expect(catalog.business.id).toBe(businessId)
    expect(catalog.ordering?.fulfilment.length).toBeGreaterThan(0)
    const item = catalog.items.find((entry) =>
      entry.options.some((option) => option.priceMinor !== null),
    )
    if (!item) throw new Error("The QA shop needs a priced item.")
    const option = item.options.find((entry) => entry.priceMinor !== null)
    if (!option || option.priceMinor === null) throw new Error("priced")

    const search = await readShopOnlineCatalog(client, {
      businessId,
      q: item.name.slice(0, 4),
    })
    expect(search.items.some((entry) => entry.id === item.id)).toBe(true)

    const bag = await checkShopOnlineBag(client, {
      businessId,
      lines: [{ itemId: item.id, offeringId: option.id, quantity: 1 }],
    })
    expect(bag.lines[0]).toMatchObject({
      available: true,
      priceMinor: option.priceMinor,
    })

    // A stale price is refused with the storefront's own line issue.
    const order = {
      clientRequestId: randomUUID(),
      lines: [
        {
          itemId: item.id,
          offeringId: option.id,
          quantity: "1",
          observedUnitPriceMinor: option.priceMinor,
        },
      ],
      customerName: "Ngozi Okafor",
      customerPhone: "0803 555 4417",
      fulfilment: catalog.ordering?.fulfilment.includes("pickup")
        ? "pickup"
        : "delivery",
      deliveryAddress: "12 Fola Osibo Road, Lekki",
    }
    const stale = await submitShopOnlineOrder(
      client,
      {
        businessId,
        order: {
          ...order,
          clientRequestId: randomUUID(),
          lines: [{ ...order.lines[0], observedUnitPriceMinor: 1 }],
        },
      },
      receipt,
    )
    expect(stale.ok).toBe(false)

    const invalid = await submitShopOnlineOrder(
      client,
      { businessId, order: { ...order, customerName: "" } },
      receipt,
    )
    expect(invalid).toMatchObject({ ok: false })

    const sent = await submitShopOnlineOrder(
      client,
      { businessId, order },
      receipt,
    )
    if (!sent.ok) throw new Error(sent.message)
    expect(sent.receiptUrl).toMatch(/^https:\/\/.+\/receipt\/.+/)
    const again = await submitShopOnlineOrder(
      client,
      { businessId, order },
      receipt,
    )
    expect(again).toMatchObject({ ok: true, replayed: true })
  },
)
