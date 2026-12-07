import { afterAll, expect, setDefaultTimeout, test } from "bun:test"
import { randomUUID } from "node:crypto"
import type { PrismaClient } from "../../../generated/prisma/client"
import { createCatalogItem } from "../catalog"
import { deleteQaTenant } from "../qa-maintenance"
import { listFollowedShops } from "./follows"
import { attachShoppingGuest, startShopperGuest } from "./guests"
import { getOrActivateShopCode, setShopExperiences } from "./shop"
import {
  applyShopOrderCommand,
  cancelShopOrder,
  createShopOrder,
  findShopOrderByTillCode,
  getShopOrder,
  listShopOrders,
  lookupShopItem,
  reopenShopOrder,
  submitShopOrder,
} from "./shop-orders"

setDefaultTimeout(240_000)
/**
 * Guarded: runs against the local QA database only
 * (`RUN_DATABASE_INTEGRATION_TESTS=1`). Throwaway QA businesses (with a real
 * catalog) and users are deleted afterwards.
 */
const check =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "1" ? test : test.skip

const cleanup = { tenants: [] as string[], users: [] as string[] }
afterAll(async () => {
  if (process.env.RUN_DATABASE_INTEGRATION_TESTS !== "1") return
  const { prisma } = await import("../../client")
  for (const tenantId of cleanup.tenants) {
    await prisma.tenant.update({
      where: { id: tenantId },
      data: { qaPurgeStartedAt: new Date() },
    })
    await deleteQaTenant(prisma, tenantId)
  }
  await prisma.user.deleteMany({ where: { id: { in: cleanup.users } } })
})

const run = randomUUID().slice(0, 8)

async function shopWithCatalog(db: PrismaClient, label: string) {
  const owner = await db.user.create({
    data: {
      email: `shop-order-${label}-${run}@example.invalid`,
      name: "Owner",
      ageBand: "ADULT",
    },
    select: { id: true },
  })
  cleanup.users.push(owner.id)
  const tenant = await db.tenant.create({
    data: {
      slug: `shop-order-${label}-${run}`,
      name: `Shop ${label}`,
      type: "MERCHANT",
      enabledModes: ["MERCHANT"],
      dataClassification: "QA",
      qaSourceDomain: "shop-orders.test",
      qaMarkedAt: new Date(),
      metadata: {
        retailOps: { subscription: { planId: "growth", status: "active" } },
      },
      users: { create: { userId: owner.id, role: "OWNER", status: "ACTIVE" } },
      shoppingSetting: { create: { inStore: true } },
    },
    select: { id: true, slug: true },
  })
  cleanup.tenants.push(tenant.id)
  const store = await db.store.create({
    data: { tenantId: tenant.id, slug: "main", name: "Main" },
  })
  const scope = {
    actorUserId: owner.id,
    storeId: store.id,
    tenantId: tenant.id,
  }
  const product = (
    name: string,
    barcode: string,
    /** Undefined: a product with no price set yet. */
    fixedPriceMinor?: number,
  ) =>
    createCatalogItem(db, {
      ...scope,
      clientOperationId: `create-${randomUUID()}`,
      kind: "product",
      name,
      unitConfiguration: {
        canonicalBalanceScale: 0,
        units: [
          {
            factor: "1",
            key: "piece",
            name: "Piece",
            stockBehavior: "canonical_shared",
            transactionScale: 0,
          },
        ],
      },
      variants: [
        {
          key: "default",
          name,
          isDefault: true,
          offerings: [
            {
              key: "piece",
              name: "Piece",
              inventoryUnitKey: "piece",
              barcode,
              pricingPolicy: "fixed",
              ...(fixedPriceMinor === undefined ? {} : { fixedPriceMinor }),
            },
          ],
        },
      ],
    } as Parameters<typeof createCatalogItem>[1])
  await product("Milk 1L", `MILK-${label}-${run}`, 120_000)
  await product("Fresh bread", `BREAD-${label}-${run}`)
  const code = await getOrActivateShopCode(db, {
    tenantId: tenant.id,
    actorUserId: owner.id,
  })
  return {
    tenantId: tenant.id,
    slug: tenant.slug,
    ownerId: owner.id,
    code,
    milk: `MILK-${label}-${run}`,
    bread: `BREAD-${label}-${run}`,
  }
}

async function guest(db: PrismaClient) {
  const started = await startShopperGuest(db, {
    surface: "app",
    ageBand: "ADULT",
  })
  cleanup.users.push(started.userId)
  return started
}

let n = 0
const id = (prefix: string) => `${prefix}-${run}-${++n}`

check(
  "scan lookup: real prices, missing price, unknown, other business",
  async () => {
    const { prisma: db } = await import("../../client")
    const a = await shopWithCatalog(db, "a")
    const b = await shopWithCatalog(db, "b")
    expect(
      await lookupShopItem(db, { tenantId: a.tenantId, barcode: a.milk }),
    ).toMatchObject({
      status: "found",
      item: {
        name: "Milk 1L",
        unitName: "Piece",
        priceMinor: 120_000,
        priceState: "PRICED",
        currencyCode: "NGN",
      },
    })
    expect(
      await lookupShopItem(db, { tenantId: a.tenantId, barcode: a.bread }),
    ).toMatchObject({
      status: "found",
      item: {
        name: "Fresh bread",
        priceMinor: null,
        priceState: "MISSING_PRICE",
      },
    })
    // B's barcode is unknown at A (tenant isolation), and links never match.
    expect(
      await lookupShopItem(db, { tenantId: a.tenantId, barcode: b.milk }),
    ).toEqual({ status: "unknown", barcode: b.milk })
    expect(
      (
        await lookupShopItem(db, {
          tenantId: a.tenantId,
          barcode: "https://example.com/x",
        })
      ).status,
    ).toBe("unknown")
    await setShopExperiences(db, {
      tenantId: b.tenantId,
      slug: b.slug,
      actorUserId: b.ownerId,
      inStore: false,
    })
    await expect(
      lookupShopItem(db, { tenantId: b.tenantId, barcode: b.milk }),
    ).rejects.toMatchObject({ code: "SHOP_NOT_AVAILABLE" })
  },
)

check(
  "order lines are idempotent; submit locks with a till QR; cancel",
  async () => {
    const { prisma: db } = await import("../../client")
    const a = await shopWithCatalog(db, "c")
    const b = await shopWithCatalog(db, "d")
    const me = await guest(db)
    const clientOrderId = id("order")
    const created = await createShopOrder(db, {
      tenantId: a.tenantId,
      shopperUserId: me.userId,
      clientOrderId,
    })
    expect(created).toMatchObject({
      created: true,
      order: { status: "OPEN", currencyCode: "NGN", till: null },
    })
    // Replayed create → same order; creating keeps the shop in the list.
    const replayed = await createShopOrder(db, {
      tenantId: a.tenantId,
      shopperUserId: me.userId,
      clientOrderId,
    })
    expect(replayed).toMatchObject({
      created: false,
      order: { id: created.order.id },
    })
    expect(
      (await listFollowedShops(db, { userId: me.userId })).lastOpened,
    ).toBe(a.tenantId)
    const orderId = created.order.id
    const shopper = { orderId, shopperUserId: me.userId }

    const milkLine = id("line")
    const add = {
      kind: "add" as const,
      commandId: id("cmd"),
      clientLineId: milkLine,
      quantity: 2,
      barcode: a.milk,
    }
    const first = await applyShopOrderCommand(db, { ...shopper, command: add })
    expect(first).toMatchObject({
      replayed: false,
      line: { quantity: 2, unitPriceMinor: 120_000, name: "Milk 1L" },
    })
    // The same command again (offline replay) changes nothing.
    const again = await applyShopOrderCommand(db, { ...shopper, command: add })
    expect(again).toMatchObject({ replayed: true, line: { quantity: 2 } })
    // A new add to the same client line adds to it.
    await applyShopOrderCommand(db, {
      ...shopper,
      command: { ...add, commandId: id("cmd"), quantity: 1 },
    })
    const breadLine = id("line")
    const bread = await applyShopOrderCommand(db, {
      ...shopper,
      command: {
        kind: "add",
        commandId: id("cmd"),
        clientLineId: breadLine,
        quantity: 1,
        barcode: a.bread,
      },
    })
    expect(bread.line.unitPriceMinor).toBeNull()
    // Unknown here (B's item): refused, nothing recorded.
    const unknownCommand = id("cmd")
    await expect(
      applyShopOrderCommand(db, {
        ...shopper,
        command: {
          kind: "add",
          commandId: unknownCommand,
          clientLineId: id("line"),
          quantity: 1,
          barcode: b.milk,
        },
      }),
    ).rejects.toMatchObject({ code: "ITEM_NOT_FOUND" })
    expect(
      await db.shopOrderCommand.count({
        where: { orderId, commandId: unknownCommand },
      }),
    ).toBe(0)
    // "Add" on an item the shop doesn't list: no offering, no price.
    const unlistedLine = id("line")
    const unlisted = await applyShopOrderCommand(db, {
      ...shopper,
      command: {
        kind: "add",
        commandId: id("cmd"),
        clientLineId: unlistedLine,
        quantity: 1,
        barcode: b.milk,
        unlisted: true,
      },
    })
    expect(unlisted.line).toMatchObject({
      offeringId: null,
      barcode: b.milk,
      unitPriceMinor: null,
    })
    await applyShopOrderCommand(db, {
      ...shopper,
      command: {
        kind: "remove",
        commandId: id("cmd"),
        clientLineId: unlistedLine,
      },
    })
    await applyShopOrderCommand(db, {
      ...shopper,
      command: {
        kind: "setQuantity",
        commandId: id("cmd"),
        clientLineId: milkLine,
        quantity: 4,
      },
    })
    const removeBread = {
      kind: "remove" as const,
      commandId: id("cmd"),
      clientLineId: breadLine,
    }
    await applyShopOrderCommand(db, { ...shopper, command: removeBread })
    let detail = await getShopOrder(db, shopper)
    expect(detail.summary).toEqual({
      lineCount: 1,
      itemCount: 4,
      pricedTotalMinor: 480_000,
      missingPriceLineCount: 0,
    })
    await applyShopOrderCommand(db, {
      ...shopper,
      command: {
        kind: "restore",
        commandId: id("cmd"),
        clientLineId: breadLine,
      },
    })
    detail = await getShopOrder(db, shopper)
    expect(detail.summary).toMatchObject({
      lineCount: 2,
      itemCount: 5,
      pricedTotalMinor: 480_000,
      missingPriceLineCount: 1,
    })

    // Another shopper can't see or change it.
    const stranger = await guest(db)
    await expect(
      getShopOrder(db, { orderId, shopperUserId: stranger.userId }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" })
    await expect(
      applyShopOrderCommand(db, {
        orderId,
        shopperUserId: stranger.userId,
        command: { ...add, commandId: id("cmd") },
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" })
    // Same client order id at another shop is refused.
    await expect(
      createShopOrder(db, {
        tenantId: b.tenantId,
        shopperUserId: me.userId,
        clientOrderId,
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" })

    // Submit: locked, with a QR the cashier scans; submitting again shows the same QR.
    const submitted = await submitShopOrder(db, shopper)
    expect(submitted.order.status).toBe("SUBMITTED")
    const till = submitted.order.till
    if (!till) throw new Error("Expected a till QR")
    expect(till.qrValue).toBe(`ewatrade-order:${till.token}`)
    expect((await submitShopOrder(db, shopper)).order.till).toEqual(till)
    await expect(
      applyShopOrderCommand(db, {
        ...shopper,
        command: { ...add, commandId: id("cmd") },
      }),
    ).rejects.toMatchObject({ code: "ORDER_NOT_OPEN" })
    // An already-applied command still replays after the lock.
    expect(
      (await applyShopOrderCommand(db, { ...shopper, command: removeBread }))
        .replayed,
    ).toBe(true)
    // The cashier finds it only at this business.
    expect(
      await findShopOrderByTillCode(db, {
        tenantId: a.tenantId,
        scanned: till.qrValue,
      }),
    ).toMatchObject({ id: orderId, summary: { lineCount: 2 } })
    expect(
      await findShopOrderByTillCode(db, {
        tenantId: b.tenantId,
        scanned: till.qrValue,
      }),
    ).toBeNull()

    // Unlock to add items: back to OPEN, the old QR stops working, a new submit issues another.
    const reopened = await reopenShopOrder(db, shopper)
    expect(reopened.order).toMatchObject({ status: "OPEN", till: null })
    expect((await reopenShopOrder(db, shopper)).replayed).toBe(true)
    expect(
      await findShopOrderByTillCode(db, {
        tenantId: a.tenantId,
        scanned: till.qrValue,
      }),
    ).toBeNull()
    const resubmitted = await submitShopOrder(db, shopper)
    expect(resubmitted.order.till?.qrValue).not.toBe(till.qrValue)

    // Empty orders can't go to the till.
    const empty = await createShopOrder(db, {
      tenantId: a.tenantId,
      shopperUserId: me.userId,
      clientOrderId: id("order"),
    })
    await expect(
      submitShopOrder(db, {
        orderId: empty.order.id,
        shopperUserId: me.userId,
      }),
    ).rejects.toMatchObject({ code: "ORDER_EMPTY" })

    // Cancel clears the QR; the cashier can no longer find it.
    const cancelled = await cancelShopOrder(db, shopper)
    expect(cancelled.order).toMatchObject({ status: "CANCELLED", till: null })
    expect(
      await findShopOrderByTillCode(db, {
        tenantId: a.tenantId,
        scanned: till.qrValue,
      }),
    ).toBeNull()

    // Listing is per shop and per shopper.
    const listed = await listShopOrders(db, {
      tenantId: a.tenantId,
      shopperUserId: me.userId,
    })
    expect(listed.orders.map((o) => o.id)).toEqual([empty.order.id, orderId])
    expect(
      (
        await listShopOrders(db, {
          tenantId: a.tenantId,
          shopperUserId: me.userId,
          status: "OPEN",
        })
      ).orders.map((o) => o.id),
    ).toEqual([empty.order.id])
    expect(
      (
        await listShopOrders(db, {
          tenantId: b.tenantId,
          shopperUserId: me.userId,
        })
      ).orders,
    ).toEqual([])

    // In-store switched off: no new orders.
    await setShopExperiences(db, {
      tenantId: a.tenantId,
      slug: a.slug,
      actorUserId: a.ownerId,
      inStore: false,
    })
    await expect(
      createShopOrder(db, {
        tenantId: a.tenantId,
        shopperUserId: me.userId,
        clientOrderId: id("order"),
      }),
    ).rejects.toMatchObject({ code: "SHOP_NOT_AVAILABLE" })
  },
)

check("securing moves a guest's in-store orders to the account", async () => {
  const { prisma: db } = await import("../../client")
  const a = await shopWithCatalog(db, "e")
  const me = await guest(db)
  const order = await createShopOrder(db, {
    tenantId: a.tenantId,
    shopperUserId: me.userId,
    clientOrderId: id("order"),
  })
  await applyShopOrderCommand(db, {
    orderId: order.order.id,
    shopperUserId: me.userId,
    command: {
      kind: "add",
      commandId: id("cmd"),
      clientLineId: id("line"),
      quantity: 1,
      barcode: a.milk,
    },
  })
  const account = await db.user.create({
    data: {
      email: `shop-order-account-${run}@example.invalid`,
      name: "Ada",
      ageBand: "ADULT",
    },
    select: { id: true },
  })
  cleanup.users.push(account.id)
  const attached = await attachShoppingGuest(db, {
    guestSessionToken: me.sessionToken,
    accountUserId: account.id,
  })
  expect(attached.shopTenantIds).toEqual([a.tenantId])
  const mine = await listShopOrders(db, {
    tenantId: a.tenantId,
    shopperUserId: account.id,
  })
  expect(mine.orders.map((o) => o.id)).toEqual([order.order.id])
  expect(mine.orders[0]?.summary.itemCount).toBe(1)
  expect(
    (
      await listShopOrders(db, {
        tenantId: a.tenantId,
        shopperUserId: me.userId,
      })
    ).orders,
  ).toEqual([])
})
