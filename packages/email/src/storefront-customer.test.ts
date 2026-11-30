import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

// @ts-expect-error Bun test runtime types are outside the email package tsconfig.
import { afterEach, describe, expect, test } from "bun:test"

import type { EmailMessage, EmailTransport } from "./index"
import { sendStorefrontCustomerEmail, storefrontCustomerSender } from "./index"
import { storefrontCustomerEmailFixtures as fixtures } from "./storefront-customer-fixtures"

const saved = { ...process.env }
const originalFetch = globalThis.fetch

afterEach(() => {
  for (const key of Object.keys(process.env))
    if (!(key in saved)) Reflect.deleteProperty(process.env, key)
  Object.assign(process.env, saved)
  globalThis.fetch = originalFetch
})

function recorder() {
  const sent: EmailMessage[] = []
  const transport: EmailTransport = {
    async send(message) {
      sent.push(message)
      return { provider: "fake", providerMessageId: "msg_1" }
    },
  }
  return { sent, transport }
}

describe("sendStorefrontCustomerEmail", () => {
  test("sends with business display name, reply-to, tags and idempotency key", async () => {
    const { sent, transport } = recorder()
    const result = await sendStorefrontCustomerEmail({
      ...fixtures.approved,
      from: "EwaTrade <noreply@ewatrade.com>",
      to: " Feyi@Example.com ",
      transport,
    })

    expect(result).toMatchObject({
      idempotencyKey:
        "storefront-customer:sfr_preview_1048:approved:feyi@example.com",
      kind: "approved",
      provider: "fake",
      providerMessageId: "msg_1",
      status: "sent",
      to: "Feyi@Example.com",
    })
    expect(result.sentAt).toBeString()
    expect(sent[0]?.from).toBe(
      "Amina Home & Trade via EwaTrade <noreply@ewatrade.com>",
    )
    expect(sent[0]?.replyTo).toBe("hello@aminahome.example")
    expect(sent[0]?.subject).toBe(
      "Order AH-1048 confirmed: payment details · Amina Home & Trade",
    )
    expect(sent[0]?.text).toContain("Account number: 0123456789")
    expect(sent[0]?.tags).toContainEqual({ name: "kind", value: "approved" })
  })

  test("omits reply-to when the business has no valid contact email", async () => {
    const { sent, transport } = recorder()
    await sendStorefrontCustomerEmail({
      ...fixtures.completed,
      business: { name: "Shop", contactEmail: "not-an-email" },
      to: "c@example.com",
      transport,
    })
    expect(sent[0]?.replyTo).toBeUndefined()
  })

  test("skips an invalid recipient and reports transport failures without throwing", async () => {
    const { sent, transport } = recorder()
    const skipped = await sendStorefrontCustomerEmail({
      ...fixtures.completed,
      to: "",
      transport,
    })
    expect(skipped.status).toBe("skipped")
    expect(sent).toHaveLength(0)

    const failed = await sendStorefrontCustomerEmail({
      ...fixtures.completed,
      to: "c@example.com",
      transport: {
        send: async () => {
          throw new Error("boom")
        },
      },
    })
    expect(failed).toMatchObject({ error: "boom", status: "failed" })
    expect(failed.failedAt).toBeString()
  })

  test("sender display name cannot inject headers", () => {
    expect(
      storefrontCustomerSender(
        'Evil\r\nBcc: x@y.z <a@b.c>, "x"',
        "noreply@ewatrade.com",
      ),
    ).toBe("Evil Bcc: x@y.z a@b.c x via EwaTrade <noreply@ewatrade.com>")
    expect(storefrontCustomerSender("", "noreply@ewatrade.com")).toBe(
      "noreply@ewatrade.com",
    )
  })

  test("local console mode never calls Resend and writes a preview file", async () => {
    const directory = await mkdtemp(join(tmpdir(), "ewatrade-sf-email-"))
    process.env.APP_ENV = "local"
    process.env.NODE_ENV = "development"
    process.env.EMAIL_DELIVERY_MODE = "console"
    process.env.RESEND_API_KEY = "re_test_key"
    process.env.EMAIL_PREVIEW_DIR = directory
    Reflect.deleteProperty(process.env, "EMAIL_CAPTURE_FILE")
    let fetchCalls = 0
    globalThis.fetch = (async () => {
      fetchCalls += 1
      return new Response("{}")
    }) as unknown as typeof fetch

    try {
      const result = await sendStorefrontCustomerEmail({
        ...fixtures.ready_for_pickup,
        to: "c@example.com",
      })
      expect(result.status).toBe("sent")
      expect(result.provider).toBe("console")
      expect(fetchCalls).toBe(0)
      expect(result.previewPath).toStartWith(directory)
      expect(await readFile(result.previewPath ?? "", "utf8")).toContain(
        "ready for pickup",
      )
    } finally {
      await rm(directory, { force: true, recursive: true })
    }
  })
})
