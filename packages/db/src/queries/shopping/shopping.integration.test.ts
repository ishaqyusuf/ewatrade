import { afterAll, expect, setDefaultTimeout, test } from "bun:test"
import { randomUUID } from "node:crypto"
import type { PrismaClient } from "../../../generated/prisma/client"
import { ShoppingError } from "./errors"
import { createShoppingMall, listShoppingMalls } from "./malls"
import { getLatestShoppingPrices, recordShoppingPrice } from "./prices"
import {
  createShoppingProduct,
  listShoppingMallCatalog,
  lookupShoppingBarcode,
} from "./products"
import {
  applyShoppingLineCommand,
  finishShoppingTrip,
  getShoppingTripDetail,
  listShoppingTrips,
  openShoppingTrip,
  reconcileShoppingTrip,
  reopenShoppingTrip,
} from "./trips"

setDefaultTimeout(180_000)
/**
 * Guarded: runs against the local QA database only
 * (`RUN_DATABASE_INTEGRATION_TESTS=1`). Creates two throwaway businesses and
 * their users, and deletes them (Shopping rows cascade with the business).
 */
const check =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "1" ? test : test.skip

const cleanup = { tenants: [] as string[], users: [] as string[] }
afterAll(async () => {
  if (process.env.RUN_DATABASE_INTEGRATION_TESTS !== "1") return
  const { prisma } = await import("../../client")
  await prisma.tenant.deleteMany({ where: { id: { in: cleanup.tenants } } })
  await prisma.user.deleteMany({ where: { id: { in: cleanup.users } } })
})

async function business(db: PrismaClient, label: string) {
  const run = randomUUID().slice(0, 8)
  const user = await db.user.create({
    data: {
      email: `shopping-${label}-${run}@example.invalid`,
      name: `Shopping ${label}`,
      ageBand: "ADULT",
    },
    select: { id: true },
  })
  cleanup.users.push(user.id)
  const tenant = await db.tenant.create({
    data: {
      slug: `shopping-test-${label}-${run}`,
      name: `Shopping test ${label}`,
      type: "MERCHANT",
      dataClassification: "QA",
      users: { create: { userId: user.id, role: "OWNER" } },
      shoppingSetting: { create: { enabled: true } },
    },
    select: { id: true },
  })
  cleanup.tenants.push(tenant.id)
  return { tenantId: tenant.id, userId: user.id }
}

check(
  "one business never sees another's malls, products, prices or trips",
  async () => {
    const { prisma: db } = await import("../../client")
    const a = await business(db, "a")
    const b = await business(db, "b")
    const mallA = (
      await createShoppingMall(db, {
        tenantId: a.tenantId,
        name: "Ikeja  City Mall",
        actorUserId: a.userId,
      })
    ).mall
    // Same name, other case/spacing: the same mall, not a second one.
    expect(
      await createShoppingMall(db, {
        tenantId: a.tenantId,
        name: "ikeja city mall",
        actorUserId: a.userId,
      }),
    ).toMatchObject({
      created: false,
      mall: { id: mallA.id, name: "Ikeja City Mall" },
    })
    const mallB = (
      await createShoppingMall(db, {
        tenantId: b.tenantId,
        name: "Ikeja City Mall",
        actorUserId: b.userId,
      })
    ).mall
    expect(mallB.id).not.toBe(mallA.id)
    expect(
      (await listShoppingMalls(db, { tenantId: b.tenantId })).map((m) => m.id),
    ).toEqual([mallB.id])

    const productA = (
      await createShoppingProduct(db, {
        tenantId: a.tenantId,
        barcode: "5449000000996",
        actorUserId: a.userId,
      })
    ).product
    // The same barcode is a separate product in another business.
    const productB = (
      await createShoppingProduct(db, {
        tenantId: b.tenantId,
        barcode: "5449000000996",
        actorUserId: b.userId,
      })
    ).product
    expect(productB.id).not.toBe(productA.id)

    await recordShoppingPrice(db, {
      tenantId: a.tenantId,
      mallId: mallA.id,
      productId: productA.id,
      priceMinor: 50_000,
      currencyCode: "NGN",
      source: "SHELF",
      actorUserId: a.userId,
    })
    expect(
      await lookupShoppingBarcode(db, {
        tenantId: b.tenantId,
        barcode: "5449000000996",
        mallId: mallB.id,
      }),
    ).toMatchObject({ product: { id: productB.id }, latestPrice: null })
    // Business B cannot read A's mall prices even with A's ids.
    expect(
      (
        await getLatestShoppingPrices(db, {
          tenantId: b.tenantId,
          mallId: mallA.id,
          productIds: [productA.id],
        })
      ).size,
    ).toBe(0)

    const { trip } = await openShoppingTrip(db, {
      tenantId: a.tenantId,
      mallId: mallA.id,
      shopperUserId: a.userId,
      currencyCode: "NGN",
    })
    // B cannot open a trip at A's mall, list A's trips or read A's trip.
    await expect(
      openShoppingTrip(db, {
        tenantId: b.tenantId,
        mallId: mallA.id,
        shopperUserId: b.userId,
        currencyCode: "NGN",
      }),
    ).rejects.toBeInstanceOf(ShoppingError)
    expect(
      (
        await listShoppingTrips(db, {
          tenantId: b.tenantId,
          viewer: { userId: b.userId, canManage: true },
        })
      ).trips,
    ).toEqual([])
    await expect(
      getShoppingTripDetail(db, {
        tenantId: b.tenantId,
        tripId: trip.id,
        viewer: { userId: b.userId, canManage: true },
      }),
    ).rejects.toBeInstanceOf(ShoppingError)
    await expect(
      applyShoppingLineCommand(db, {
        tenantId: b.tenantId,
        tripId: trip.id,
        viewer: { userId: b.userId, canManage: true },
        command: {
          kind: "add",
          commandId: `cmd-${randomUUID()}`,
          clientLineId: `line-${randomUUID()}`,
          productId: productA.id,
          quantity: 1,
        },
      }),
    ).rejects.toBeInstanceOf(ShoppingError)
  },
)

check(
  "one product per barcode; prices are append-only and the latest wins; reconcile stores totals",
  async () => {
    const { prisma: db } = await import("../../client")
    const a = await business(db, "c")
    const runner = await db.user.create({
      data: {
        email: `shopping-runner-${randomUUID()}@example.invalid`,
        name: "Runner",
        ageBand: "ADULT",
      },
      select: { id: true },
    })
    cleanup.users.push(runner.id)
    const mall = (
      await createShoppingMall(db, {
        tenantId: a.tenantId,
        name: "Palms",
        actorUserId: a.userId,
      })
    ).mall

    // Two shoppers adding the same new barcode at once make one product.
    const [first, second] = await Promise.all([
      createShoppingProduct(db, {
        tenantId: a.tenantId,
        barcode: " 6151100000012 ",
        clientProductId: `p-${randomUUID()}`,
        actorUserId: a.userId,
      }),
      createShoppingProduct(db, {
        tenantId: a.tenantId,
        barcode: "6151100000012",
        clientProductId: `p-${randomUUID()}`,
        name: "Peak milk",
        actorUserId: runner.id,
      }),
    ])
    expect(first.product.id).toBe(second.product.id)
    expect([first.created, second.created].sort()).toEqual([false, true])
    expect(
      await db.shoppingProduct.count({
        where: { tenantId: a.tenantId, barcode: "6151100000012" },
      }),
    ).toBe(1)
    const milk = first.product

    // Trip 1: open (twice → resumed), scan known + new + loose items.
    const opened = await openShoppingTrip(db, {
      tenantId: a.tenantId,
      mallId: mall.id,
      shopperUserId: runner.id,
      currencyCode: "NGN",
      clientTripId: `trip-${randomUUID()}`,
    })
    expect(opened.resumed).toBe(false)
    expect(
      (
        await openShoppingTrip(db, {
          tenantId: a.tenantId,
          mallId: mall.id,
          shopperUserId: runner.id,
          currencyCode: "NGN",
        })
      ).trip.id,
    ).toBe(opened.trip.id)
    const viewer = { userId: runner.id, canManage: false }
    const tripId = opened.trip.id
    const milkLine = `line-${randomUUID()}`
    const add = {
      kind: "add" as const,
      commandId: `cmd-${randomUUID()}`,
      clientLineId: milkLine,
      productId: milk.id,
      quantity: 2,
      shelfPriceMinor: 120_000,
    }
    const added = await applyShoppingLineCommand(db, {
      tenantId: a.tenantId,
      tripId,
      viewer,
      command: add,
    })
    expect(added.line).toMatchObject({
      quantity: 2,
      unitPriceMinor: 120_000,
      priceSource: "SHELF",
    })
    // Replaying the same command is a no-op.
    expect(
      await applyShoppingLineCommand(db, {
        tenantId: a.tenantId,
        tripId,
        viewer,
        command: add,
      }),
    ).toMatchObject({ replayed: true, line: { quantity: 2 } })
    // Scanning the same product again (new client line id) increments the line.
    const again = await applyShoppingLineCommand(db, {
      tenantId: a.tenantId,
      tripId,
      viewer,
      command: {
        kind: "add",
        commandId: `cmd-${randomUUID()}`,
        clientLineId: `line-${randomUUID()}`,
        productId: milk.id,
        quantity: 1,
      },
    })
    expect(again.line).toMatchObject({
      clientLineId: milkLine,
      quantity: 3,
      unitPriceMinor: 120_000,
    })
    const bread = await applyShoppingLineCommand(db, {
      tenantId: a.tenantId,
      tripId,
      viewer,
      command: {
        kind: "add",
        commandId: `cmd-${randomUUID()}`,
        clientLineId: `line-${randomUUID()}`,
        quantity: 1,
        newProduct: {
          clientProductId: `p-${randomUUID()}`,
          name: "Loose bread",
        },
      },
    })
    expect(bread.line).toMatchObject({
      unitPriceMinor: null,
      priceSource: "MISSING",
      product: { barcode: null, name: "Loose bread" },
    })
    const soap = await applyShoppingLineCommand(db, {
      tenantId: a.tenantId,
      tripId,
      viewer,
      command: {
        kind: "add",
        commandId: `cmd-${randomUUID()}`,
        clientLineId: `line-${randomUUID()}`,
        quantity: 1,
        newProduct: {
          clientProductId: `p-${randomUUID()}`,
          barcode: "8901030000017",
        },
      },
    })
    await applyShoppingLineCommand(db, {
      tenantId: a.tenantId,
      tripId,
      viewer,
      command: {
        kind: "remove",
        commandId: `cmd-${randomUUID()}`,
        clientLineId: soap.line.clientLineId,
      },
    })

    const detail = await getShoppingTripDetail(db, {
      tenantId: a.tenantId,
      tripId,
      viewer,
    })
    expect(detail.summary).toEqual({
      lineCount: 2,
      itemCount: 4,
      pricedTotalMinor: 360_000,
      missingPriceLineCount: 1,
    })

    await finishShoppingTrip(db, { tenantId: a.tenantId, tripId, viewer })
    await expect(
      applyShoppingLineCommand(db, {
        tenantId: a.tenantId,
        tripId,
        viewer,
        command: {
          kind: "increment",
          commandId: `cmd-${randomUUID()}`,
          clientLineId: milkLine,
          by: 1,
        },
      }),
    ).rejects.toMatchObject({ code: "TRIP_NOT_OPEN" })

    // Receipt: milk was 115,000 each; bread line total 90,000 for 2 (till count differs).
    const reconcileCommand = `cmd-${randomUUID()}`
    const reconciled = await reconcileShoppingTrip(db, {
      tenantId: a.tenantId,
      tripId,
      viewer,
      commandId: reconcileCommand,
      receiptTotalMinor: 440_000,
      lines: [
        { lineId: again.line.id, unitPriceMinor: 115_000 },
        { lineId: bread.line.id, quantity: 2, lineTotalMinor: 90_000 },
      ],
    })
    expect(reconciled.trip).toMatchObject({
      status: "RECONCILED",
      cartTotalMinor: 435_000,
      receiptTotalMinor: 440_000,
      differenceMinor: 5_000,
    })
    expect(
      (
        await reconcileShoppingTrip(db, {
          tenantId: a.tenantId,
          tripId,
          viewer,
          commandId: reconcileCommand,
          receiptTotalMinor: 1,
          lines: [],
        })
      ).replayed,
    ).toBe(true)

    // Append-only: the shelf price row is still there next to the receipt row.
    const history = await db.shoppingPrice.findMany({
      where: { tenantId: a.tenantId, productId: milk.id },
      orderBy: { createdAt: "asc" },
      select: { source: true, priceMinor: true },
    })
    expect(history).toEqual([
      { source: "SHELF", priceMinor: 120_000 },
      { source: "RECEIPT", priceMinor: 115_000 },
    ])

    // Trip 2 at the same mall: the receipt price is remembered.
    const scan = await lookupShoppingBarcode(db, {
      tenantId: a.tenantId,
      barcode: "6151100000012",
      mallId: mall.id,
    })
    expect(scan.latestPrice).toMatchObject({
      priceMinor: 115_000,
      source: "RECEIPT",
      stale: false,
    })
    const catalog = await listShoppingMallCatalog(db, {
      tenantId: a.tenantId,
      mallId: mall.id,
    })
    expect(
      catalog.products.find((p) => p.id === milk.id)?.latestPrice?.priceMinor,
    ).toBe(115_000)
    const trip2 = await openShoppingTrip(db, {
      tenantId: a.tenantId,
      mallId: mall.id,
      shopperUserId: runner.id,
      currencyCode: "NGN",
    })
    expect(trip2.resumed).toBe(false)
    const known = await applyShoppingLineCommand(db, {
      tenantId: a.tenantId,
      tripId: trip2.trip.id,
      viewer,
      command: {
        kind: "add",
        commandId: `cmd-${randomUUID()}`,
        clientLineId: `line-${randomUUID()}`,
        productId: milk.id,
        quantity: 1,
      },
    })
    expect(known.line).toMatchObject({
      unitPriceMinor: 115_000,
      priceSource: "KNOWN",
    })

    // A newer shelf observation becomes the current price.
    await recordShoppingPrice(db, {
      tenantId: a.tenantId,
      mallId: mall.id,
      productId: milk.id,
      priceMinor: 118_000,
      currencyCode: "NGN",
      source: "SHELF",
      actorUserId: runner.id,
    })
    expect(
      (
        await getLatestShoppingPrices(db, {
          tenantId: a.tenantId,
          mallId: mall.id,
          productIds: [milk.id],
        })
      ).get(milk.id)?.priceMinor,
    ).toBe(118_000)

    // Only the owner can reopen; the change is recorded.
    await expect(
      reopenShoppingTrip(db, { tenantId: a.tenantId, tripId, viewer }),
    ).rejects.toMatchObject({ code: "SHOPPING_OWNER_ONLY" })
    const reopened = await reopenShoppingTrip(db, {
      tenantId: a.tenantId,
      tripId,
      viewer: { userId: a.userId, canManage: true },
      reason: "Wrong milk price",
    })
    expect(reopened.status).toBe("AWAITING_RECEIPT")
    const events = (
      await getShoppingTripDetail(db, {
        tenantId: a.tenantId,
        tripId,
        viewer: { userId: a.userId, canManage: true },
      })
    ).events.map((e) => e.kind)
    expect(events).toEqual(["OPENED", "FINISHED", "RECONCILED", "REOPENED"])
  },
)
