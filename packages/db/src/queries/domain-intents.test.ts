import { describe, expect, test } from "bun:test"

import {
  DomainIntentError,
  bindClaimedDomainIntentForNewStore,
  bindDomainIntent,
  claimAndBindDomainIntentForNewStore,
  claimDomainIntent,
  closeDomainIntent,
  getDomainIntentForTenant,
  hashDomainIntentToken,
  recordDomainIntentCheck,
  settleDomainIntentForPaidOrder,
} from "./domain-intents"
import type { DbClient } from "./types"

type Row = Record<string, unknown> & { id: string }

/** Minimal where-matcher for the operators these queries use. */
function matches(row: Row, where: Record<string, unknown> = {}): boolean {
  return Object.entries(where).every(([key, condition]) => {
    const value = row[key]
    if (
      condition !== null &&
      typeof condition === "object" &&
      !(condition instanceof Date)
    ) {
      const ops = condition as Record<string, unknown>
      if ("in" in ops) return (ops.in as unknown[]).includes(value)
      if ("not" in ops) return value !== ops.not
      if ("gt" in ops) return (value as Date) > (ops.gt as Date)
      if ("lte" in ops) return (value as Date) <= (ops.lte as Date)
      return false
    }
    return (value ?? null) === condition
  })
}

function fakeDb(
  rows: Row[],
  stores = [{ id: "store_a", tenantId: "tenant_a" }],
) {
  const pick = (row: Row | undefined) =>
    row ? { ...row, domainOrder: null } : null
  const db = {
    domainIntent: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        pick(rows.find((row) => matches(row, where))),
      findUnique: async ({ where }: { where: Record<string, unknown> }) =>
        pick(rows.find((row) => matches(row, where))),
      update: async ({
        data,
        where,
      }: {
        data: Record<string, unknown>
        where: { id: string }
      }) => {
        const row = rows.find((item) => item.id === where.id)
        if (!row) throw new Error("not found")
        Object.assign(row, data)
        return row
      },
      updateMany: async ({
        data,
        where,
      }: {
        data: Record<string, unknown>
        where: Record<string, unknown>
      }) => {
        const hit = rows.filter((row) => matches(row, where))
        for (const row of hit) Object.assign(row, data)
        return { count: hit.length }
      },
    },
    store: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        stores.find((store) => matches(store as unknown as Row, where)) ?? null,
    },
  }
  return db as unknown as DbClient
}

const future = new Date(Date.now() + 86_400_000)
const past = new Date(Date.now() - 1_000)

function intent(overrides: Partial<Row> = {}): Row {
  return {
    claimedByUserId: null,
    createdAt: new Date(),
    domainOrderId: null,
    expiresAt: future,
    id: "intent_1",
    normalizedDomain: "acme.com.ng",
    status: "AVAILABLE",
    storeId: null,
    tenantId: null,
    tokenHash: hashDomainIntentToken("token-one"),
    ...overrides,
  }
}

describe("domain intent token", () => {
  test("is stored only as a hash", () => {
    expect(hashDomainIntentToken("token-one")).toMatch(/^[0-9a-f]{64}$/)
    expect(hashDomainIntentToken(" token-one ")).toBe(
      hashDomainIntentToken("token-one"),
    )
  })

  test("is claimed once; the same user may retry, another user may not", async () => {
    const rows = [intent()]
    const db = fakeDb(rows)
    const tokenHash = hashDomainIntentToken("token-one")

    await claimDomainIntent(db, { tokenHash, userId: "user_a" })
    expect(rows[0]?.claimedByUserId).toBe("user_a")
    await expect(
      claimDomainIntent(db, { tokenHash, userId: "user_a" }),
    ).resolves.toMatchObject({ id: "intent_1" })
    await expect(
      claimDomainIntent(db, { tokenHash, userId: "user_b" }),
    ).rejects.toMatchObject({ code: "ALREADY_CLAIMED" })
    expect(rows[0]?.claimedByUserId).toBe("user_a")
  })

  test("expired, cancelled and unknown tokens are refused", async () => {
    await expect(
      claimDomainIntent(fakeDb([intent({ expiresAt: past })]), {
        tokenHash: hashDomainIntentToken("token-one"),
        userId: "user_a",
      }),
    ).rejects.toMatchObject({ code: "EXPIRED" })
    await expect(
      claimDomainIntent(fakeDb([intent({ status: "CANCELLED" })]), {
        tokenHash: hashDomainIntentToken("token-one"),
        userId: "user_a",
      }),
    ).rejects.toMatchObject({ code: "CLOSED" })
    await expect(
      claimDomainIntent(fakeDb([intent()]), {
        tokenHash: hashDomainIntentToken("other"),
        userId: "user_a",
      }),
    ).rejects.toBeInstanceOf(DomainIntentError)
  })

  test("signup hook ignores a reused token instead of failing signup", async () => {
    const rows = [intent({ claimedByUserId: "user_b" })]
    expect(
      await claimAndBindDomainIntentForNewStore(fakeDb(rows), {
        storeId: "store_a",
        tenantId: "tenant_a",
        token: "token-one",
        userId: "user_a",
      }),
    ).toBeNull()
    expect(rows[0]?.tenantId).toBeNull()
  })
})

describe("tenant isolation", () => {
  test("binding needs the claimer and a store of that tenant", async () => {
    const rows = [intent({ claimedByUserId: "user_a" })]
    const db = fakeDb(rows, [
      { id: "store_a", tenantId: "tenant_a" },
      { id: "store_b", tenantId: "tenant_b" },
    ])
    await expect(
      bindDomainIntent(db, {
        intentId: "intent_1",
        storeId: "store_b",
        tenantId: "tenant_a",
        userId: "user_a",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" })
    await expect(
      bindDomainIntent(db, {
        intentId: "intent_1",
        storeId: "store_a",
        tenantId: "tenant_a",
        userId: "user_b",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" })
    await bindDomainIntent(db, {
      intentId: "intent_1",
      storeId: "store_a",
      tenantId: "tenant_a",
      userId: "user_a",
    })
    expect(rows[0]).toMatchObject({ storeId: "store_a", tenantId: "tenant_a" })
    // Once bound, never moves to another business of the same user.
    await expect(
      bindDomainIntent(db, {
        intentId: "intent_1",
        storeId: "store_b",
        tenantId: "tenant_b",
        userId: "user_a",
      }),
    ).rejects.toMatchObject({ code: "ALREADY_BOUND" })
  })

  test("reads and closes are scoped to the tenant", async () => {
    const rows = [
      intent({
        claimedByUserId: "user_a",
        storeId: "store_a",
        tenantId: "tenant_a",
      }),
    ]
    const db = fakeDb(rows)
    expect(
      await getDomainIntentForTenant(db, {
        intentId: "intent_1",
        tenantId: "tenant_b",
      }),
    ).toBeNull()
    expect(
      await getDomainIntentForTenant(db, { tenantId: "tenant_b" }),
    ).toBeNull()
    await expect(
      closeDomainIntent(db, {
        action: "cancel",
        intentId: "intent_1",
        tenantId: "tenant_b",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" })
    expect(rows[0]?.status).toBe("AVAILABLE")
    await closeDomainIntent(db, {
      action: "pay_later",
      intentId: "intent_1",
      tenantId: "tenant_a",
    })
    expect(rows[0]?.status).toBe("AVAILABLE")
    expect(rows[0]?.payLaterAt).toBeInstanceOf(Date)
  })

  test("the store hook binds only the creating owner's claimed intent", async () => {
    const rows = [intent({ claimedByUserId: "user_b" })]
    expect(
      await bindClaimedDomainIntentForNewStore(fakeDb(rows), {
        storeId: "store_a",
        tenantId: "tenant_a",
        userId: "user_a",
      }),
    ).toBeNull()
    expect(rows[0]?.tenantId).toBeNull()
  })
})

describe("lifecycle", () => {
  test("a check never moves an intent back from checkout or payment", async () => {
    const rows = [intent({ status: "AWAITING_PAYMENT" })]
    expect(
      await recordDomainIntentCheck(fakeDb(rows), {
        checkedAt: new Date(),
        intentId: "intent_1",
        isPremium: false,
        status: "TAKEN",
      }),
    ).toBe(false)
    expect(rows[0]?.status).toBe("AWAITING_PAYMENT")
  })

  test("a paid order settles its intent once", async () => {
    const rows = [
      intent({
        domainOrderId: "order_1",
        status: "AWAITING_PAYMENT",
        tenantId: "tenant_a",
      }),
    ]
    const db = fakeDb(rows)
    const order = {
      id: "order_1",
      normalizedDomain: "acme.com.ng",
      tenantId: "tenant_a",
    }
    expect(await settleDomainIntentForPaidOrder(db, order)).toEqual(
      rows[0] as never,
    )
    expect(rows[0]?.status).toBe("PAID")
    expect(await settleDomainIntentForPaidOrder(db, order)).toBeNull()
  })

  test("an earlier attempt's order still settles the tenant's open intent", async () => {
    const rows = [
      intent({
        domainOrderId: "order_2",
        status: "AWAITING_PAYMENT",
        tenantId: "tenant_a",
      }),
    ]
    await settleDomainIntentForPaidOrder(fakeDb(rows), {
      id: "order_1",
      normalizedDomain: "acme.com.ng",
      tenantId: "tenant_a",
    })
    expect(rows[0]).toMatchObject({ domainOrderId: "order_1", status: "PAID" })
  })
})
