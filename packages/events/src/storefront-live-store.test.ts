import { expect, test } from "bun:test"
import { publicCartOfferingIds } from "./policy"
import {
  InMemoryLiveBackingStore,
  STOREFRONT_LIVE_WINDOW_MS,
  StorefrontLiveStore,
  liveTenantApproved,
} from "./storefront-live-store"

const smallShirt = {
  offeringId: "off-shirt-s",
  catalogItemId: "item-shirt",
  itemName: "Cotton Shirt",
  optionName: "Small",
  unitLabel: "piece",
  unitPriceMinor: 500000,
  currencyCode: "NGN",
}

const largeShirt = {
  offeringId: "off-shirt-l",
  catalogItemId: "item-shirt",
  itemName: "Cotton Shirt",
  optionName: "Large",
  unitLabel: "piece",
  unitPriceMinor: 550000,
  currencyCode: "NGN",
}

test("worked shirt example: add, merge, add variant, edit quantity, remove, checkout, submit, and tombstone", async () => {
  let clock = Date.parse("2026-12-23T10:02:00.000Z")
  const backing = new InMemoryLiveBackingStore(() => clock)
  const store = new StorefrontLiveStore({ store: backing, now: () => clock })
  const base = {
    tenantId: "tenant-a",
    siteId: "site-a",
    visitorKey: "vis-1",
    cartGenerationId: "gen-1",
  }

  // 10:02 — Add 2 small shirts
  await store.recordCartSnapshot({
    ...base,
    revision: 1,
    stage: "in_cart",
    source: "add",
    lines: [{ ...smallShirt, quantity: "2" }],
  })

  // 10:04 — Add 1 more small shirt (merge -> 3)
  clock = Date.parse("2026-12-23T10:04:00.000Z")
  await store.recordCartSnapshot({
    ...base,
    revision: 2,
    stage: "in_cart",
    source: "add",
    lines: [{ ...smallShirt, quantity: "3" }],
  })

  // 10:05 — Add 1 large shirt -> 1 active cart, 1 product, 2 lines, 4 pieces
  clock = Date.parse("2026-12-23T10:05:00.000Z")
  await store.recordCartSnapshot({
    ...base,
    revision: 3,
    stage: "in_cart",
    source: "add",
    lines: [
      { ...smallShirt, quantity: "3" },
      { ...largeShirt, quantity: "1" },
    ],
  })

  let summary = await store.getLiveSummary("tenant-a")
  expect(summary.activeCartsCount).toBe(1)
  expect(summary.distinctProductsInCarts).toBe(1)
  expect(summary.unitsByUnit).toEqual([{ unitLabel: "piece", quantity: "4" }])
  expect(summary.carts.items[0]?.lineCount).toBe(2)

  // Verify firstAddedAt (10:02) vs lastAddedAt (10:04) on small shirt
  const handle = summary.carts.items[0]?.cartHandle ?? ""
  expect(handle).toBeTruthy()
  let detail = await store.getLiveCartDetail("tenant-a", handle)
  expect(detail?.lines[0]?.firstAddedAt).toBe("2026-12-23T10:02:00.000Z")
  expect(detail?.lines[0]?.lastAddedAt).toBe("2026-12-23T10:04:00.000Z")

  // 10:06 — Edit small shirt quantity 3 -> 1 (timestamps unchanged!)
  clock = Date.parse("2026-12-23T10:06:00.000Z")
  await store.recordCartSnapshot({
    ...base,
    revision: 4,
    stage: "in_cart",
    source: "edit",
    lines: [
      { ...smallShirt, quantity: "1" },
      { ...largeShirt, quantity: "1" },
    ],
  })
  detail = await store.getLiveCartDetail("tenant-a", handle)
  expect(detail?.lines[0]?.firstAddedAt).toBe("2026-12-23T10:02:00.000Z")
  expect(detail?.lines[0]?.lastAddedAt).toBe("2026-12-23T10:04:00.000Z")

  summary = await store.getLiveSummary("tenant-a")
  expect(summary.unitsByUnit).toEqual([{ unitLabel: "piece", quantity: "2" }])

  // 10:07 — Remove large shirt -> 1 line, 1 piece
  clock = Date.parse("2026-12-23T10:07:00.000Z")
  await store.recordCartSnapshot({
    ...base,
    revision: 5,
    stage: "in_cart",
    source: "remove",
    lines: [{ ...smallShirt, quantity: "1" }],
  })
  summary = await store.getLiveSummary("tenant-a")
  expect(summary.unitsByUnit).toEqual([{ unitLabel: "piece", quantity: "1" }])
  expect(summary.carts.items[0]?.lineCount).toBe(1)

  // 10:08 — Open checkout -> moves into checkout subset
  clock = Date.parse("2026-12-23T10:08:00.000Z")
  await store.recordCartSnapshot({
    ...base,
    revision: 6,
    stage: "checking_out",
    source: "stage",
    lines: [{ ...smallShirt, quantity: "1" }],
  })
  summary = await store.getLiveSummary("tenant-a")
  expect(summary.checkingOutCount).toBe(1)
  expect(summary.inCartCount).toBe(0)

  // Out-of-order older revision ignored
  const stale = await store.recordCartSnapshot({
    ...base,
    revision: 5,
    stage: "in_cart",
    source: "edit",
    lines: [{ ...smallShirt, quantity: "9" }],
  })
  expect(stale).toEqual({ accepted: false, reason: "stale_revision" })

  // Successful submission closes generation with tombstone
  await store.closeCart({ ...base, reason: "submitted" })
  summary = await store.getLiveSummary("tenant-a")
  expect(summary.activeCartsCount).toBe(0)
  expect(summary.checkingOutCount).toBe(0)

  // Delayed write cannot reopen closed generation
  const reopened = await store.recordCartSnapshot({
    ...base,
    revision: 7,
    stage: "in_cart",
    source: "add",
    lines: [{ ...smallShirt, quantity: "1" }],
  })
  expect(reopened).toEqual({ accepted: false, reason: "generation_closed" })
})

test("enforces 20-line cap, sensitive suppression, restored bag timestamps, tenant isolation, and 5-minute expiry", async () => {
  let clock = Date.parse("2026-12-23T12:00:00.000Z")
  const backing = new InMemoryLiveBackingStore(() => clock)
  const store = new StorefrontLiveStore({ store: backing, now: () => clock })

  // 21st line rejected
  const tooMany = Array.from({ length: 21 }, (_, idx) => ({
    ...smallShirt,
    offeringId: `off-${idx}`,
    quantity: "1",
  }))
  expect(
    await store.recordCartSnapshot({
      tenantId: "tenant-a",
      siteId: "site-a",
      visitorKey: "vis-1",
      cartGenerationId: "gen-many",
      revision: 1,
      stage: "in_cart",
      source: "add",
      lines: tooMany,
    }),
  ).toEqual({ accepted: false, reason: "line_limit_exceeded" })

  // Restored bag + fractional unit + sensitive line suppressed
  await store.recordCartSnapshot({
    tenantId: "tenant-a",
    siteId: "site-a",
    visitorKey: "vis-2",
    cartGenerationId: "gen-2",
    revision: 1,
    stage: "in_cart",
    source: "restored",
    lines: [
      {
        offeringId: "off-rice",
        catalogItemId: "item-rice",
        itemName: "Ofada Rice",
        optionName: "Per kg",
        unitLabel: "kg",
        quantity: "1.5",
        unitPriceMinor: 200000,
        currencyCode: "NGN",
      },
      {
        offeringId: "off-rx",
        catalogItemId: "item-rx",
        itemName: "Regulated Prescription",
        optionName: null,
        unitLabel: "pack",
        quantity: "1",
        unitPriceMinor: 100000,
        currencyCode: "NGN",
        sensitive: true,
      },
    ],
  })

  const aSummary = await store.getLiveSummary("tenant-a")
  const bSummary = await store.getLiveSummary("tenant-b")
  expect(bSummary.activeCartsCount).toBe(0)
  expect(aSummary.activeCartsCount).toBe(1)
  expect(aSummary.unitsByUnit).toEqual([{ unitLabel: "kg", quantity: "1.5" }])
  expect(aSummary.carts.items[0]?.hasSuppressedLines).toBe(true)

  const detail = await store.getLiveCartDetail(
    "tenant-a",
    aSummary.carts.items[0]?.cartHandle ?? "",
  )
  expect(detail?.lines).toHaveLength(1)
  expect(detail?.lines[0]?.firstAddedAt).toBeNull()
  expect(detail?.lines[0]?.firstSeenAt).toBe("2026-12-23T12:00:00.000Z")

  // Advance clock past 5-minute expiry -> cart & visitor expire and drop
  clock += STOREFRONT_LIVE_WINDOW_MS + 1000
  const expired = await store.getLiveSummary("tenant-a")
  expect(expired.status).toBe("empty")
  expect(expired.liveVisitors).toBe(0)
  expect(expired.activeCartsCount).toBe(0)
})

test("concurrent snapshots retain the latest revision and cannot race a close", async () => {
  const store = new StorefrontLiveStore({
    store: new InMemoryLiveBackingStore(() => 1000),
    now: () => 1000,
  })
  const base = {
    tenantId: "a",
    siteId: "s",
    visitorKey: "v",
    cartGenerationId: "gen",
  }
  const write = (revision: number) =>
    store.recordCartSnapshot({
      ...base,
      revision,
      source: "add",
      stage: "in_cart",
      lines: [{ ...smallShirt, quantity: String(revision) }],
    })
  await Promise.all([write(1), write(2)])
  expect((await store.getLiveSummary("a")).unitsByUnit[0]?.quantity).toBe("2")
  await Promise.all([
    write(3),
    store.closeCart({ ...base, reason: "submitted" }),
  ])
  expect((await store.getLiveSummary("a")).activeCartsCount).toBe(0)
  expect(await write(4)).toEqual({
    accepted: false,
    reason: "generation_closed",
  })
})

test("live detail requires exact tenant approval in addition to enablement", () => {
  const env = { LOGLY_STOREFRONT_LIVE_ENABLED: "true" }
  expect(liveTenantApproved("a", env)).toBe(false)
  const approved = { ...env, STOREFRONT_LIVE_APPROVED_TENANTS: "b, aa" }
  expect(liveTenantApproved("a", approved)).toBe(false)
  expect(liveTenantApproved("aa", approved)).toBe(true)
  expect(
    liveTenantApproved("b", {
      ...approved,
      LOGLY_STOREFRONT_LIVE_ENABLED: "false",
    }),
  ).toBe(false)
})

test("global enablement needs both flags and private items never qualify", () => {
  const global = {
    LOGLY_STOREFRONT_LIVE_ENABLED: "true",
    STOREFRONT_LIVE_APPROVED_TENANTS: "*",
  }
  expect(liveTenantApproved("a", global)).toBe(true)
  expect(liveTenantApproved("", global)).toBe(false)
  expect(
    liveTenantApproved("a", {
      ...global,
      LOGLY_STOREFRONT_LIVE_ENABLED: "false",
    }),
  ).toBe(false)
  expect(
    liveTenantApproved("a", {
      ...global,
      STOREFRONT_LIVE_APPROVED_TENANTS: "*,b",
    }),
  ).toBe(false)
  expect([
    ...publicCartOfferingIds([
      { name: "Tea", options: [{ id: "1" }, { id: "2", name: "Rx" }] },
      { name: "Medical tests", options: [{ id: "3" }] },
      { name: "Item", category: { name: "Pharmacy" }, options: [{ id: "4" }] },
    ]),
  ]).toEqual(["1"])
})
