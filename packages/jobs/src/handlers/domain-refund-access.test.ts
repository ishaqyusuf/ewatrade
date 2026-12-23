import { expect, test } from "bun:test"
import { checkRefundAccess, refundWorkerKey } from "./domain-refund-access"

const env = {
  APP_ENV: "production",
  NODE_ENV: "production",
  DEV_PROFILE: "production",
  DOMAIN_PAYSTACK_MODE: "shared",
  DOMAIN_PAYSTACK_SECRET_KEY: "rk_live_fixture",
}

test("shared worker rejects missing, full, test and subscription credentials", async () => {
  let requests = 0
  for (const override of [
    { DOMAIN_PAYSTACK_SECRET_KEY: undefined },
    { DOMAIN_PAYSTACK_SECRET_KEY: "sk_live_fixture" },
    { DOMAIN_PAYSTACK_SECRET_KEY: "rk_test_fixture" },
    { PAYSTACK_SUBSCRIPTION_SECRET_KEY: "rk_live_subscription" },
    { APP_ENV: "preview" },
  ]) {
    const config = { ...env, ...override }
    expect(refundWorkerKey(config)).toBeNull()
    expect(
      (
        await checkRefundAccess(config, async () => {
          requests++
          return Response.json({})
        })
      ).result,
    ).toBe("configuration-rejected")
  }
  expect(requests).toBe(0)
})

test("manual check only reads, keeps sales closed and never returns provider data", async () => {
  for (const status of [200, 401, 403, 500]) {
    let requestMade = false
    const result = await checkRefundAccess(env, async (url, init) => {
      requestMade = true
      expect(url).toBe("https://api.paystack.co/refund?perPage=1")
      expect(init?.method).toBe("GET")
      expect(init?.redirect).toBe("error")
      expect(init?.headers).toEqual({ Authorization: "Bearer rk_live_fixture" })
      return Response.json({ private: "hidden" }, { status })
    })
    expect(requestMade).toBe(true)
    expect(result).toEqual({
      status,
      salesApproved: false,
      result: status === 200 ? "read-accepted" : "read-unconfirmed",
    })
  }
})

test("transport failures never propagate sensitive errors", async () => {
  const result = await checkRefundAccess(env, async () => {
    throw new Error("sensitive")
  })
  expect(result).toEqual({ salesApproved: false, result: "unreachable" })
})
