import { describe, expect, test } from "bun:test"
import {
  alertBadgeCount,
  bindPushAlertSession,
  endPushAlertSession,
  planAlertPushOpen,
} from "./business-alert-push-model"

describe("planAlertPushOpen", () => {
  test("opens directly when the push is for the active business", () => {
    expect(
      planAlertPushOpen(
        { url: "/order/o1", receiptId: "r1", tenantId: "t1" },
        "t1",
      ),
    ).toEqual({ url: "/order/o1", receiptId: "r1", switchTo: null })
  })

  test("switches business first when the push is for another business", () => {
    expect(
      planAlertPushOpen(
        { url: "/website-requests/q1", receiptId: "r2", tenantId: "t2" },
        "t1",
      ),
    ).toEqual({ url: "/website-requests/q1", receiptId: "r2", switchTo: "t2" })
  })

  test("keeps older pushes without a business on the active one", () => {
    expect(planAlertPushOpen({ url: "/order/o1" }, "t1")).toEqual({
      url: "/order/o1",
      receiptId: null,
      switchTo: null,
    })
  })

  test("ignores external links and empty payloads", () => {
    expect(planAlertPushOpen({ url: "https://evil.test" }, "t1")).toBeNull()
    expect(planAlertPushOpen(null, "t1")).toBeNull()
    expect(planAlertPushOpen("nope", "t1")).toBeNull()
    expect(
      planAlertPushOpen({ url: "https://x.test", receiptId: "r1" }, "t1"),
    ).toEqual({ url: null, receiptId: "r1", switchTo: null })
  })
})

describe("alertBadgeCount", () => {
  test("mirrors the unread count and clears at zero", () => {
    expect(alertBadgeCount(true, 3)).toBe(3)
    expect(alertBadgeCount(true, 0)).toBe(0)
  })
  test("leaves the badge alone until the count loads", () => {
    expect(alertBadgeCount(true, undefined)).toBeNull()
  })
  test("clears when this member gets no alerts", () => {
    expect(alertBadgeCount(false, 7)).toBe(0)
  })
})

describe("endPushAlertSession", () => {
  test("unregisters this phone and clears the badge", async () => {
    const calls: string[] = []
    bindPushAlertSession({
      unregister: async () => calls.push("unregister"),
      clearBadge: async () => calls.push("badge"),
    })
    await endPushAlertSession()
    expect(calls.sort()).toEqual(["badge", "unregister"])
    // Already ended: nothing runs twice.
    await endPushAlertSession()
    expect(calls).toHaveLength(2)
  })

  test("never blocks sign-out on a hung or failing request", async () => {
    bindPushAlertSession({
      unregister: () => new Promise(() => {}),
      clearBadge: async () => null,
    })
    const started = Date.now()
    await endPushAlertSession({ timeoutMs: 20 })
    expect(Date.now() - started).toBeLessThan(1000)

    bindPushAlertSession({
      unregister: async () => {
        throw new Error("offline")
      },
      clearBadge: async () => {
        throw new Error("no permission")
      },
    })
    await expect(endPushAlertSession()).resolves.toBeUndefined()
  })

  test("skips the request when the token was already rejected", async () => {
    let unregistered = false
    bindPushAlertSession({
      unregister: async () => {
        unregistered = true
      },
      clearBadge: async () => null,
    })
    await endPushAlertSession({ unregister: false })
    expect(unregistered).toBe(false)
  })

  test("an unbound hook no longer runs on sign-out", async () => {
    let ran = false
    const unbind = bindPushAlertSession({
      unregister: async () => {
        ran = true
      },
      clearBadge: async () => null,
    })
    unbind()
    await endPushAlertSession()
    expect(ran).toBe(false)
  })
})
