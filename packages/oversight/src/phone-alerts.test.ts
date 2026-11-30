import { expect, test } from "bun:test"
import { createOversightRoutes } from "./routes"
const original = {
  read: process.env.OVERSIGHT_READ_KEY,
  write: process.env.OVERSIGHT_WRITE_KEY,
}
async function keys(run: () => Promise<void>) {
  process.env.OVERSIGHT_READ_KEY = "read-".padEnd(40, "r")
  process.env.OVERSIGHT_WRITE_KEY = "write-".padEnd(40, "w")
  try {
    await run()
  } finally {
    if (original.read === undefined)
      Reflect.deleteProperty(process.env, "OVERSIGHT_READ_KEY")
    else process.env.OVERSIGHT_READ_KEY = original.read
    if (original.write === undefined)
      Reflect.deleteProperty(process.env, "OVERSIGHT_WRITE_KEY")
    else process.env.OVERSIGHT_WRITE_KEY = original.write
  }
}
const db = () => {
  throw new Error("Database must not be reached by invalid requests")
}
const put = (body: string, key?: string) => ({
  method: "PUT",
  headers: key ? { Authorization: `Bearer ${key}` } : {},
  body,
})

test("phone alert reads need the read key and writes need the write key", () =>
  keys(async () => {
    const app = createOversightRoutes(db, {
      allowNotificationPolicyWrites: true,
    })
    expect((await app.request("/phone-alerts")).status).toBe(401)
    expect((await app.request("/phone-alerts/analytics")).status).toBe(401)
    expect((await app.request("/phone-alerts/businesses")).status).toBe(401)
    expect(
      (
        await app.request("/phone-alerts/analytics", {
          headers: {
            Authorization: `Bearer ${process.env.OVERSIGHT_WRITE_KEY}`,
          },
        })
      ).status,
    ).toBe(401)
    expect(
      (
        await app.request(
          "/phone-alerts",
          put("{}", process.env.OVERSIGHT_READ_KEY),
        )
      ).status,
    ).toBe(401)
    process.env.OVERSIGHT_WRITE_KEY = process.env.OVERSIGHT_READ_KEY
    expect(
      (
        await app.request(
          "/phone-alerts",
          put("{}", process.env.OVERSIGHT_WRITE_KEY),
        )
      ).status,
    ).toBe(401)
  }))

test("a read-only service refuses phone alert writes", () =>
  keys(async () => {
    const app = createOversightRoutes(db)
    const response = await app.request(
      "/phone-alerts",
      put("{}", process.env.OVERSIGHT_WRITE_KEY),
    )
    expect(response.status).toBe(503)
  }))

test("invalid writes and periods are rejected before database access", () =>
  keys(async () => {
    const app = createOversightRoutes(db, {
      allowNotificationPolicyWrites: true,
    })
    const types = {
      "order.storefront_requested": true,
      "service.storefront_requested": true,
      "customer.storefront_replied": true,
      "request.storefront_reminder": true,
      "payment.storefront_reported": true,
      "inventory.low_stock": true,
      "inventory.out_of_stock": true,
    }
    const valid = {
      actorId: "owner",
      commandId: crypto.randomUUID(),
      expectedRevision: 0,
      reason: "Turn push off",
      enabled: true,
      pushEnabled: false,
      types,
      pausedTenantIds: [],
      pushUnitCostUsd: 0,
    }
    for (const body of [
      "{",
      JSON.stringify({ ...valid, reason: "x" }),
      JSON.stringify({ ...valid, pushUnitCostUsd: 2 }),
      JSON.stringify({ ...valid, extra: true }),
      JSON.stringify({ ...valid, actorId: undefined }),
      "x".repeat(64_001),
    ])
      expect(
        (
          await app.request(
            "/phone-alerts",
            put(body, process.env.OVERSIGHT_WRITE_KEY),
          )
        ).status,
      ).toBe(400)
    expect(
      (
        await app.request("/phone-alerts/analytics?days=14", {
          headers: {
            Authorization: `Bearer ${process.env.OVERSIGHT_READ_KEY}`,
          },
        })
      ).status,
    ).toBe(400)
  }))
