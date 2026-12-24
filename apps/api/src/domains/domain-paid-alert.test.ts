import { afterEach, expect, spyOn, test } from "bun:test"
import { createHmac } from "node:crypto"
import { notifyDomainPaid } from "./domain-paid-alert"

const previous = {
  VERCEL_ENV: process.env.VERCEL_ENV,
  DOMAIN_OPERATIONS_READ_KEY: process.env.DOMAIN_OPERATIONS_READ_KEY,
}
afterEach(() => {
  for (const [name, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
})

test("only production hints at an order, signed and isolated from failures", async () => {
  const key = "test-only-".repeat(4)
  process.env.DOMAIN_OPERATIONS_READ_KEY = key
  const request = spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(null, { status: 202 }),
  )
  const warning = spyOn(console, "warn").mockImplementation(() => {})
  try {
    process.env.VERCEL_ENV = "preview"
    await notifyDomainPaid("cuid123")
    expect(request).not.toHaveBeenCalled()
    process.env.VERCEL_ENV = "production"
    await notifyDomainPaid("cuid123")
    expect(request).toHaveBeenCalledTimes(1)
    const [url, init] = request.mock.calls[0] ?? []
    expect(url).toBe("https://oversight.ishaqyusuf.com/api/domain-alerts")
    expect(init?.body).toBeUndefined()
    expect(init?.redirect).toBe("error")
    const headers = new Headers(init?.headers)
    expect(headers.get("x-domain-project")).toBe("ewatrade")
    expect(headers.get("x-domain-order")).toBe("cuid123")
    expect(headers.get("x-domain-signature")).toBe(
      createHmac("sha256", key)
        .update(
          [
            "domain-paid-v1",
            "ewatrade",
            headers.get("x-domain-timestamp"),
            "cuid123",
          ].join("\n"),
        )
        .digest("hex"),
    )
    request.mockRejectedValueOnce(new Error("timeout"))
    await notifyDomainPaid("cuid123")
    expect(warning).toHaveBeenCalledTimes(1)
  } finally {
    request.mockRestore()
    warning.mockRestore()
  }
})
